import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AnyUser, RequirePermissions } from '../../common/decorators/access.decorators';
import { ListQueryDto } from '../../common/pagination';
import { CreateUserDto, ReasonDto, SetRolesDto, UpdateUserDto, UserQueryDto } from './users.dto';
import { UsersService } from './users.service';

@ApiTags('Users')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @RequirePermissions('users.view')
  list(@Query() q: UserQueryDto) {
    return this.users.list(q);
  }

  @Get('options')
  @RequirePermissions('users.view', 'departments.manage', 'audit.view')
  options(@Query() q: ListQueryDto) {
    return this.users.options(q.search);
  }

  /** The staff directory, for choosing who to invite, assign or share with. Names and departments only. */
  @Get('colleagues')
  @AnyUser()
  colleagues(@Query() q: ListQueryDto) {
    return this.users.colleagues(q.search);
  }

  @Get('export')
  @RequirePermissions('users.export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="users.csv"')
  export(@Query() q: UserQueryDto) {
    return this.users.export(q);
  }

  @Get(':id')
  @RequirePermissions('users.view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.get(id);
  }

  @Post()
  @RequirePermissions('users.create')
  @Header('Cache-Control', 'no-store')
  create(@Body() dto: CreateUserDto) {
    return this.users.create(dto);
  }

  @Patch(':id')
  @HttpCode(204)
  @RequirePermissions('users.update')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateUserDto) {
    return this.users.update(id, dto);
  }

  @Put(':id/roles')
  @HttpCode(204)
  @RequirePermissions('users.update')
  setRoles(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SetRolesDto) {
    return this.users.setRoles(id, dto.roleIds);
  }

  @Post(':id/suspend')
  @HttpCode(204)
  @RequirePermissions('users.suspend')
  suspend(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto) {
    return this.users.suspend(id, dto.reason);
  }

  @Post(':id/reactivate')
  @HttpCode(204)
  @RequirePermissions('users.suspend')
  reactivate(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.reactivate(id);
  }

  @Post(':id/link')
  @RequirePermissions('users.create', 'users.update')
  @Header('Cache-Control', 'no-store')
  makeLink(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.makeLink(id);
  }

  @Post(':id/sign-out-everywhere')
  @HttpCode(204)
  @RequirePermissions('users.suspend')
  signOut(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.signOutEverywhere(id);
  }
}
