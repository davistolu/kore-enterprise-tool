import { randomUUID } from 'node:crypto';
import { Body, Controller, Delete, Get, Header, HttpCode, Injectable, Logger, Param, ParseUUIDPipe, Put, Query, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import sharp from 'sharp';
import { RequirePermissions } from '../../common/decorators/access.decorators';
import { invalid, notFound } from '../../common/errors';
import { Decimal } from '../../common/validation/fields';
import { type Db, PrismaService } from '../../database/prisma.service';
import { FileStore } from '../../infrastructure/storage/file-store';
import { type AuditEntry, AuditService } from '../audit-logs/audit.service';
import { EmployeesService } from './employees.service';

const MAX_BYTES = 10 * 1024 * 1024;
const FACE = 900;
/** Below this many pixels across, the face prints blurred on a card. */
const SMALLEST = 300;
type Part = 'full' | 'face';
type By = Pick<AuditEntry, 'organisationId' | 'actor'>;
const keyOf = (folder: string, part: Part) => `${folder}/${part}.jpg`;

/** The square that goes on the card. All are fractions, so they hold at any size. */
export class PhotoCropDto {
  @Decimal({ min: 0, max: 1, description: 'Left edge, as a part of the width.' }) left: number;
  @Decimal({ min: 0, max: 1, description: 'Top edge, as a part of the height.' }) top: number;
  @Decimal({ min: 0.1, max: 1, description: 'Side of the square, as a part of the shorter side.' }) size: number;
}

/** An employee's passport photograph: the whole picture for their record, and the square used on their ID card. */
@Injectable()
export class PhotosService {
  private readonly log = new Logger('Photos');
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FileStore,
    private readonly audit: AuditService,
    private readonly employees: EmployeesService,
  ) {}

  async replace(id: string, upload: Buffer | undefined, crop: PhotoCropDto) {
    if (!upload?.length) throw invalid('Choose a picture first.', { photo: 'Choose a picture.' });
    const who = await this.employees.get(id, 'employees.update');
    await this.put(id, `${who.firstName} ${who.lastName}`, Boolean(who.photoAt), upload, crop);
  }

  /** Stores a picture. The caller has already checked who is asking. */
  async put(id: string, label: string, replacing: boolean, upload: Buffer, crop: PhotoCropDto, by?: By) {
    const { full, face } = await this.prepare(upload, crop);
    // A new folder each time, so nobody ever sees half of one picture and half of another.
    const folder = `employees/${id}/photo-${randomUUID()}`;
    await this.files.put(keyOf(folder, 'full'), full, 'image/jpeg');
    await this.files.put(keyOf(folder, 'face'), face, 'image/jpeg');
    await this.save(id, folder, label, replacing ? `Replaced ${label}’s passport photo` : `Added ${label}’s passport photo`, by);
  }

  async remove(id: string) {
    const who = await this.employees.get(id, 'employees.update');
    if (who.photoAt) await this.save(id, null, `${who.firstName} ${who.lastName}`, `Removed ${who.firstName} ${who.lastName}’s passport photo`);
  }

  async read(id: string, part: Part) {
    await this.employees.get(id);
    return (await this.load(this.prisma, id, part)) ?? Promise.reject(notFound('photo'));
  }

  /** For other modules, which must already have checked who is asking. */
  async load(db: Db, employeeId: string, part: Part): Promise<Buffer | null> {
    const row = await db.employee.findUnique({ where: { id: employeeId }, select: { photoKey: true } });
    return row?.photoKey ? this.files.get(keyOf(row.photoKey, part)) : null;
  }

  private async save(id: string, folder: string | null, label: string, summary: string, by?: By) {
    const old = await this.prisma.$transaction(async (tx) => {
      const before = await tx.employee.findUniqueOrThrow({ where: { id }, select: { photoKey: true } });
      await tx.employee.update({ where: { id }, data: { photoKey: folder, photoAt: folder ? new Date() : null } });
      await this.audit.record(tx, { action: 'employee.photo_changed', targetType: 'employee', targetId: id, targetLabel: label, summary, ...by });
      return before.photoKey;
    });
    if (!old) return;
    for (const part of ['full', 'face'] as const) await this.files.remove(keyOf(old, part)).catch((e: Error) => this.log.warn(`An old photo could not be removed: ${e.message}`));
  }

  /** Draws the picture again from scratch. That drops hidden details such as where it was taken, and anything that isn't a picture. */
  private async prepare(upload: Buffer, crop: PhotoCropDto) {
    const unusable = (m: string) => invalid(m, { photo: m });
    let upright: { data: Buffer; info: sharp.OutputInfo };
    try {
      const image = sharp(upload, { limitInputPixels: 60_000_000, failOn: 'error' });
      const { format } = await image.metadata();
      if (!['jpeg', 'png', 'webp'].includes(format)) throw new Error(format);
      upright = await image.rotate().flatten({ background: '#fff' }).toColourspace('srgb').toBuffer({ resolveWithObject: true });
    } catch {
      throw unusable('That file can’t be used. Choose a JPG, PNG or WebP picture.');
    }
    const { width, height } = upright.info;
    const side = Math.round(crop.size * Math.min(width, height));
    if (side < SMALLEST) throw unusable('The face would print blurred. Zoom out, or choose a larger picture.');
    const left = Math.min(Math.round(crop.left * width), width - side);
    const top = Math.min(Math.round(crop.top * height), height - side);
    const [full, face] = await Promise.all([
      sharp(upright.data).resize({ width: 1400, height: 1800, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer(),
      sharp(upright.data).extract({ left, top, width: side, height: side }).resize(FACE, FACE).jpeg({ quality: 90 }).toBuffer(),
    ]);
    return { full, face };
  }
}

@ApiTags('Employees')
@Controller('employees/:id/photo')
export class PhotosController {
  constructor(private readonly photos: PhotosService) {}

  /** The address carries the time it changed, so a browser may keep its own copy. */
  @Get()
  @RequirePermissions('employees.view')
  @Header('Cache-Control', 'private, max-age=86400')
  async get(@Param('id', ParseUUIDPipe) id: string, @Query('part') part?: string) {
    return new StreamableFile(await this.photos.read(id, part === 'full' ? 'full' : 'face'), { type: 'image/jpeg', disposition: 'inline' });
  }

  @Put()
  @HttpCode(204)
  @RequirePermissions('employees.update')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: MAX_BYTES, files: 1, fields: 5 } }))
  replace(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: { buffer: Buffer } | undefined, @Body() crop: PhotoCropDto) {
    return this.photos.replace(id, file?.buffer, crop);
  }

  @Delete()
  @HttpCode(204)
  @RequirePermissions('employees.update')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.photos.remove(id);
  }
}
