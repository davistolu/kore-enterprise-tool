import { Body, Controller, Header, HttpCode, HttpStatus, Inject, Injectable, Param, ParseUUIDPipe, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { RequestContext } from '../../common/context/request-context';
import { Public, RequirePermissions } from '../../common/decorators/access.decorators';
import { AppError, conflict, invalid } from '../../common/errors';
import { newToken, sha256 } from '../../common/utils/crypto';
import { Day, Decimal, Email, Text } from '../../common/validation/fields';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { type Db, PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit-logs/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { EmployeesService } from './employees.service';
import { PhotosService } from './photos';

const DAYS = 14;

export class JoinTokenDto {
  @Text({ max: 100 }) token: string;
}
export class JoinDto extends JoinTokenDto {
  @Email() personalEmail: string;
  @Text({ min: 6, max: 30 }) personalPhone: string;
  @Day() dateOfBirth: string;
  @Text({ min: 5, max: 250 }) address: string;
  @Text({ min: 2, max: 120 }) nextOfKinName: string;
  @Text({ min: 6, max: 30 }) nextOfKinPhone: string;
  @Text({ max: 40 }) nextOfKinRelation: string;
  @Decimal({ min: 0, max: 1, optional: true }) left?: number;
  @Decimal({ min: 0, max: 1, optional: true }) top?: number;
  @Decimal({ min: 0.1, max: 1, optional: true }) size?: number;
}

const ended = () => new AppError(HttpStatus.GONE, 'link_ended', 'This link has expired or was already used. Ask HR for a new one.');

/** Lets a new employee fill in their own private details without an account. The link is copied and passed on by hand. */
@Injectable()
export class ProfileLinksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly employees: EmployeesService,
    private readonly photos: PhotosService,
    private readonly notifications: NotificationsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Any earlier link stops working. */
  make(id: string) {
    return this.prisma.$transaction(async (tx) => {
      const who = await this.employees.get(id, 'employees.update', tx);
      if (who.status === 'LEFT') throw conflict('This person has left.');
      const token = newToken();
      const expiresAt = new Date(Date.now() + DAYS * 86_400_000);
      await tx.profileLink.deleteMany({ where: { employeeId: id, usedAt: null } });
      await tx.profileLink.create({ data: { employeeId: id, tokenHash: sha256(token), expiresAt, createdById: RequestContext.actor().userId } });
      const name = `${who.firstName} ${who.lastName}`;
      await this.audit.record(tx, { action: 'employee.profile_link_made', targetType: 'employee', targetId: id, targetLabel: name, summary: `Made a profile link for ${name}` });
      // After the # so the token never reaches server logs or other sites.
      return { url: `${this.env.WEB_URL}/join#${token}`, expiresAt };
    });
  }

  private async open(tx: Db, token: string) {
    const link = await tx.profileLink.findUnique({ where: { tokenHash: sha256(token) }, include: { employee: { include: { organisation: { select: { name: true } }, position: { select: { title: true } }, department: { select: { name: true } }, branch: { select: { name: true } } } } } });
    if (!link || link.usedAt || link.expiresAt < new Date() || link.employee.status === 'LEFT') throw ended();
    return link;
  }

  /** Shows only what the person already knows. Private details on record are never sent back through a link. */
  async check(token: string) {
    const { employee: e } = await this.open(this.prisma, token);
    return { firstName: e.firstName, lastName: e.lastName, company: e.organisation.name, position: e.position?.title ?? null, department: e.department.name, branch: e.branch.name, startDate: e.startDate, hasPhoto: Boolean(e.photoAt) };
  }

  async complete({ token, left, top, size, ...details }: JoinDto, photo: Buffer | undefined) {
    const link = await this.open(this.prisma, token);
    const e = link.employee;
    const name = `${e.firstName} ${e.lastName}`;
    const by = { organisationId: e.organisationId, actor: { id: null, name } };
    const born = new Date(`${details.dateOfBirth}T00:00:00Z`);
    const age = (Date.now() - born.getTime()) / 31_557_600_000;
    if (age < 14 || age > 100) throw invalid('Check your date of birth.', { dateOfBirth: 'Check the year.' });
    // The picture goes first, because it is the part most likely to be refused, and a refusal must not use up the link.
    if (photo?.length) await this.photos.put(e.id, name, Boolean(e.photoAt), photo, { left: left ?? 0, top: top ?? 0, size: size ?? 1 }, by);
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.profileLink.updateMany({ where: { id: link.id, usedAt: null }, data: { usedAt: new Date() } });
      if (!count) throw ended();
      await tx.employee.update({ where: { id: e.id }, data: { ...details, dateOfBirth: born, profileDoneAt: new Date() } });
      await this.audit.record(tx, { ...by, action: 'employee.profile_completed', targetType: 'employee', targetId: e.id, targetLabel: name, summary: 'Filled in their own profile' });
      if (link.createdById) await this.notifications.notify(tx, [link.createdById], { category: 'people', title: `${name} completed their profile`, body: photo?.length || e.photoAt ? 'Their photo is there too, so an ID card can be made.' : 'They didn’t add a photo.', link: `/people/${e.id}`, dedupeKey: link.id });
    });
  }
}

@ApiTags('Employees')
@Controller('employees/:id/profile-link')
export class ProfileLinksController {
  constructor(private readonly links: ProfileLinksService) {}

  @Post()
  @RequirePermissions('employees.update')
  @Header('Cache-Control', 'no-store')
  make(@Param('id', ParseUUIDPipe) id: string) {
    return this.links.make(id);
  }
}

@ApiTags('Completing a profile')
@Controller('join')
@Public()
@Throttle({ default: { limit: 20, ttl: 60_000 } })
export class JoinController {
  constructor(private readonly links: ProfileLinksService) {}

  @Post('check')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  check(@Body() dto: JoinTokenDto) {
    return this.links.check(dto.token);
  }

  @Post()
  @HttpCode(204)
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 15 } }))
  complete(@Body() dto: JoinDto, @UploadedFile() file: { buffer: Buffer } | undefined) {
    return this.links.complete(dto, file?.buffer);
  }
}
