import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { AccessGuard } from './common/guards/access.guard';
import { appValidationPipe } from './common/validation/validation.pipe';
import { ConfigModule, ENV } from './config/config.module';
import type { Env } from './config/env';
import { DatabaseModule } from './database/database.module';
import { InfrastructureModule } from './infrastructure/infrastructure.module';
import { FinishWork } from './infrastructure/jobs/finish-work.interceptor';
import { RedisThrottlerStorage } from './infrastructure/throttle/redis-throttler-storage';
import { whoFor } from './infrastructure/throttle/who';
import { ApprovalsModule } from './modules/approvals/approvals.module';
import { FilesModule } from './modules/files/files.module';
import { RecruitmentModule } from './modules/recruitment/recruitment.module';
import { PerformanceModule } from './modules/performance/performance.module';
import { FinanceModule } from './modules/finance/finance.module';
import { ProcurementModule } from './modules/procurement/procurement.module';
import { PayrollModule } from './modules/payroll/payroll.module';
import { DocumentsModule } from './modules/documents/documents.module';
import { NewsModule } from './modules/news/news.module';
import { AssetsModule } from './modules/assets/assets.module';
import { StockModule } from './modules/stock/stock.module';
import { ReportsModule } from './modules/reports/reports.module';
import { OperationsModule } from './modules/operations/operations.module';
import { DoorsModule } from './modules/doors/doors.module';
import { LeaveModule } from './modules/leave/leave.module';
import { AttendanceModule } from './modules/attendance/attendance.module';
import { AuditLogsModule } from './modules/audit-logs/audit-logs.module';
import { AuthModule } from './modules/auth/auth.module';
import { CardsModule } from './modules/cards/cards.module';
import { IdCardsModule } from './modules/id-cards/id-cards.module';
import { EmployeesModule } from './modules/employees/employees.module';
import { HealthModule } from './modules/health/health.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { OfficesModule } from './modules/offices/offices.module';
import { OrganisationModule } from './modules/organisation/organisation.module';
import { RolesModule } from './modules/roles/roles.module';
import { SearchModule } from './modules/search/search.module';
import { UsersModule } from './modules/users/users.module';

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    InfrastructureModule,
    ThrottlerModule.forRootAsync({
      inject: [ENV],
      useFactory: (env: Env) => ({
        throttlers: [{ limit: 600, ttl: 60_000 }],
        getTracker: whoFor,
        // Tests sign in many times from one address.
        skipIf: () => env.NODE_ENV === 'test' && process.env.TEST_THROTTLE !== 'on',
        storage: env.REDIS_URL ? new RedisThrottlerStorage(env.REDIS_URL) : undefined,
      }),
    }),
    AuditLogsModule,
    AuthModule,
    NotificationsModule,
    RolesModule,
    UsersModule,
    OrganisationModule,
    OfficesModule,
    EmployeesModule,
    CardsModule, IdCardsModule,
    AttendanceModule,
    LeaveModule,
    DoorsModule,
    ApprovalsModule, FilesModule, RecruitmentModule, PerformanceModule, FinanceModule, ProcurementModule, PayrollModule, DocumentsModule, NewsModule, AssetsModule, StockModule, OperationsModule, ReportsModule,
    SearchModule,
    HealthModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AccessGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: FinishWork },
    { provide: APP_PIPE, useFactory: () => appValidationPipe() },
  ],
})
export class AppModule {}
