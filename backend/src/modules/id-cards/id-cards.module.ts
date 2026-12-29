import { Body, Controller, Get, Header, HttpCode, Module, Param, ParseEnumPipe, ParseUUIDPipe, Post, Query, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public, RequirePermissions } from '../../common/decorators/access.decorators';
import { EmployeesModule } from '../employees/employees.module';
import { CreateIdCardDto, IdCardQueryDto, PrintDto, PrintQueryDto, ReasonDto } from './id-cards.dto';
import { IdCardsService } from './id-cards.service';
import { PrintService } from './print.service';

const Sides = { FRONT: 'FRONT', BACK: 'BACK' } as const;

@ApiTags('ID cards')
@Controller('id-cards')
export class IdCardsController {
  constructor(private readonly cards: IdCardsService, private readonly printing: PrintService) {}

  @Get()
  @RequirePermissions('cards.view')
  list(@Query() q: IdCardQueryDto) {
    return this.cards.list(q);
  }
  @Get('templates')
  @RequirePermissions('cards.view')
  templates() {
    return this.cards.templates();
  }
  @Get(':id')
  @RequirePermissions('cards.view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.cards.get(id);
  }
  @Get(':id/picture/:side')
  @RequirePermissions('cards.view')
  @Header('Cache-Control', 'private, no-store')
  async picture(@Param('id', ParseUUIDPipe) id: string, @Param('side', new ParseEnumPipe(Sides)) side: 'FRONT' | 'BACK') {
    return new StreamableFile(await this.cards.picture(id, side), { type: 'image/png', disposition: 'inline' });
  }
  @Post()
  @RequirePermissions('cards.manage')
  create(@Body() dto: CreateIdCardDto) {
    return this.cards.create(dto);
  }
  @Post(':id/cancel')
  @HttpCode(204)
  @RequirePermissions('cards.manage')
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto) {
    return this.cards.cancel(id, dto.reason);
  }
  @Post(':id/print')
  @RequirePermissions('cards.manage')
  print(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PrintDto) {
    return this.printing.print(id, dto);
  }
}

@ApiTags('ID cards')
@Controller('print-jobs')
export class PrintJobsController {
  constructor(private readonly printing: PrintService) {}

  @Get()
  @RequirePermissions('cards.view')
  list(@Query() q: PrintQueryDto) {
    return this.printing.list(q);
  }
  @Get('printers')
  @RequirePermissions('cards.manage')
  printers() {
    return this.printing.printers();
  }
  @Get(':id')
  @RequirePermissions('cards.view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.printing.get(id);
  }
  @Post(':id/cancel')
  @HttpCode(204)
  @RequirePermissions('cards.manage')
  cancel(@Param('id', ParseUUIDPipe) id: string) {
    return this.printing.cancel(id);
  }
}

/** Opened by scanning a card, by anyone, signed in or not. */
@ApiTags('ID cards')
@Controller('id-check/:code')
@Public()
@Throttle({ default: { limit: 60, ttl: 60_000 } })
export class IdCheckController {
  constructor(private readonly cards: IdCardsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex')
  check(@Param('code') code: string) {
    return this.cards.check(code);
  }
  @Get('photo')
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex')
  async photo(@Param('code') code: string) {
    return new StreamableFile(await this.cards.checkPhoto(code), { type: 'image/jpeg', disposition: 'inline' });
  }
}

@Module({ imports: [EmployeesModule], controllers: [IdCardsController, PrintJobsController, IdCheckController], providers: [IdCardsService, PrintService], exports: [IdCardsService] })
export class IdCardsModule {}
