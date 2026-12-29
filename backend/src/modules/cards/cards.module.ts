import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../../common/decorators/access.decorators';
import type { Response } from 'express';
import { CardScanService } from './card-scan.service';
import { CardQueryDto, CardReadersDto, CardStatusDto, GiveCardDto, ScanCardDto } from './cards.dto';
import { IdCardsModule } from '../id-cards/id-cards.module';
import { CardsService } from './cards.service';

@ApiTags('Staff cards')
@Controller('cards')
export class CardsController {
  constructor(
    private readonly cards: CardsService,
    private readonly scanning: CardScanService,
  ) {}

  @Get()
  @RequirePermissions('cards.view')
  list(@Query() q: CardQueryDto) {
    return this.cards.list(q);
  }

  @Get('readers')
  @RequirePermissions('cards.manage')
  readers(@Query() q: CardReadersDto) {
    return this.scanning.readers(q.employeeId);
  }

  @Post('scan')
  @HttpCode(200)
  @RequirePermissions('cards.manage')
  scan(@Body() dto: ScanCardDto, @Res({ passthrough: true }) res: Response) {
    return this.scanning.scan(dto, (stop) => res.on('close', () => !res.writableFinished && stop()));
  }

  @Post()
  @RequirePermissions('cards.manage')
  give(@Body() dto: GiveCardDto) {
    return this.scanning.give(dto);
  }

  @Get(':id')
  @RequirePermissions('cards.view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.cards.get(id);
  }

  @Post(':id/status')
  @HttpCode(204)
  @RequirePermissions('cards.manage')
  setStatus(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CardStatusDto) {
    return this.cards.setStatus(id, dto.to, dto.reason, dto.alsoIdCard ?? true);
  }
}

@Module({ imports: [IdCardsModule], controllers: [CardsController], providers: [CardsService, CardScanService] })
export class CardsModule {}
