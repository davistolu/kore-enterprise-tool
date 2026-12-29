import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AnyUser } from '../../common/decorators/access.decorators';
import { ListQueryDto } from '../../common/pagination';
import { Flag, Ids } from '../../common/validation/fields';
import { NotificationsService } from './notifications.service';

export class NotificationQueryDto extends ListQueryDto {
  @Flag({ optional: true }) unread?: boolean;
}

export class MarkReadDto {
  @Ids({ optional: true, description: 'Leave out to mark everything as read.' }) ids?: string[];
}

@ApiTags('Notifications')
@Controller('notifications')
@AnyUser()
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  list(@Query() q: NotificationQueryDto) {
    return this.notifications.list(q, q.unread === true);
  }

  @Get('unread-count')
  async count() {
    return { count: await this.notifications.unread() };
  }

  @Post('read')
  @HttpCode(204)
  read(@Body() dto: MarkReadDto) {
    return this.notifications.markRead(dto.ids ?? undefined);
  }
}
