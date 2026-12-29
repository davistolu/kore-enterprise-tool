import { Module } from '@nestjs/common';
import { BranchesController } from './branches/branches.controller';
import { BranchesService } from './branches/branches.service';
import { CompaniesController } from './companies/companies.controller';
import { CompaniesService } from './companies/companies.service';
import { DepartmentsController } from './departments/departments.controller';
import { DepartmentsService } from './departments/departments.service';
import { LocationsController } from './locations/locations.controller';
import { LocationsService } from './locations/locations.service';
import { PositionsController } from './positions/positions.controller';
import { PositionsService } from './positions/positions.service';
import { OrganisationController } from './profile/organisation.controller';

@Module({
  controllers: [OrganisationController, CompaniesController, BranchesController, LocationsController, DepartmentsController, PositionsController],
  providers: [CompaniesService, BranchesService, LocationsService, DepartmentsService, PositionsService],
  exports: [CompaniesService, BranchesService, LocationsService, DepartmentsService, PositionsService],
})
export class OrganisationModule {}
