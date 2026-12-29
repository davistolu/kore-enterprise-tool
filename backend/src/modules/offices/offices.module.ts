import { Global, Module } from '@nestjs/common';
import { OfficeFeed } from './office-feed';
import { OfficeInbox } from './office-inbox';
import { OfficeLink } from './office-link';
import { OfficeSessions } from './office-sessions';
import { OfficeWatch } from './office-watch';
import { OfficesController } from './offices.controller';
import { OfficesService } from './offices.service';

/** Global, so cards, attendance and doors can take in office events and see how far a change has reached. */
@Global()
@Module({ controllers: [OfficesController], providers: [OfficesService, OfficeFeed, OfficeInbox, OfficeSessions, OfficeLink, OfficeWatch], exports: [OfficeFeed, OfficeInbox, OfficeSessions] })
export class OfficesModule {}
