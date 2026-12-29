import { Module } from '@nestjs/common';
import { EmployeesController } from './employees.controller';
import { EmployeesService } from './employees.service';
import { PhotosController, PhotosService } from './photos';
import { LeavingSteps } from './leaving-steps';

import { JoinController, ProfileLinksController, ProfileLinksService } from './profile-links';

@Module({ controllers: [EmployeesController, PhotosController, ProfileLinksController, JoinController], providers: [EmployeesService, PhotosService, ProfileLinksService, LeavingSteps], exports: [EmployeesService, PhotosService] })
export class EmployeesModule {}
