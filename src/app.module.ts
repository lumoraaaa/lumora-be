import { Module } from '@nestjs/common';
import { DatabaseModule } from './modules/database/database.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { RedisModule } from './modules/redis/redis.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { StaffModule } from './modules/staff/staff.module.js';
import { StudioModule } from './modules/studio/studio.module.js';
import { CatalogModule } from './modules/catalog/catalog.module.js';
import { PortfolioModule } from './modules/portfolio/portfolio.module.js';
import { ArticlesModule } from './modules/articles/articles.module.js';
import { ShootsModule } from './modules/shoots/shoots.module.js';
import { AvailabilityModule } from './modules/availability/availability.module.js';
import { BookingsModule } from './modules/bookings/bookings.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { MailModule } from './modules/mail/mail.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { WorkspaceModule } from './modules/workspace/workspace.module.js';
import { CustomersModule } from './modules/customers/customers.module.js';
import { AccountModule } from './modules/account/account.module.js';
import { MediaModule } from './modules/media/media.module.js';
import { AftercareModule } from './modules/aftercare/aftercare.module.js';
import { DashboardModule } from './modules/dashboard/dashboard.module.js';
import { FinanceModule } from './modules/finance/finance.module.js';

@Module({
  imports: [
    DatabaseModule,
    RedisModule,
    MailModule,
    NotificationsModule,
    AuthModule,
    HealthModule,
    StaffModule,
    StudioModule,
    CatalogModule,
    PortfolioModule,
    ArticlesModule,
    ShootsModule,
    AvailabilityModule,
    BookingsModule,
    PaymentsModule,
    WorkspaceModule,
    CustomersModule,
    AccountModule,
    MediaModule,
    AftercareModule,
    DashboardModule,
    FinanceModule,
  ],
})
export class AppModule {}
