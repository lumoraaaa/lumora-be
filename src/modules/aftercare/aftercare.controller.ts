import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, Public, Roles } from '../auth/auth.decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import {
  CreateReviewDto,
  CreateTicketDto,
  ModerateReviewDto,
  PageQueryDto,
  ReviewQueryDto,
  SupportQueryDto,
  TicketMessageDto,
  UpdateTicketDto,
} from './aftercare.dto.js';
import { AftercareService } from './aftercare.service.js';

@ApiTags('customer-reviews')
@Controller('me/reviews')
@Roles('CUSTOMER')
export class CustomerReviewsController {
  constructor(private readonly service: AftercareService) {}
  @Get() list(@CurrentUser() user: AuthUser, @Query() query: ReviewQueryDto) {
    return this.service.customerReviews(user, query);
  }
  @Post() create(@CurrentUser() user: AuthUser, @Body() dto: CreateReviewDto) {
    return this.service.createReview(user, dto);
  }
}

@ApiTags('admin-reviews')
@Controller('admin/reviews')
@Roles('ADMIN')
export class AdminReviewsController {
  constructor(private readonly service: AftercareService) {}
  @Get() list(@Query() query: ReviewQueryDto) {
    return this.service.adminReviews(query);
  }
  @Get(':id') detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.adminReview(id);
  }
  @Patch(':id') moderate(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ModerateReviewDto,
  ) {
    return this.service.moderateReview(user, id, dto);
  }
}

@ApiTags('public-reviews')
@Controller('reviews')
export class PublicReviewsController {
  constructor(private readonly service: AftercareService) {}
  @Public()
  @Get()
  list(@Query() query: PageQueryDto) {
    return this.service.publicReviews(query);
  }
}

@ApiTags('customer-support')
@Controller('me/support')
@Roles('CUSTOMER')
export class CustomerSupportController {
  constructor(private readonly service: AftercareService) {}
  @Get() list(@CurrentUser() user: AuthUser, @Query() query: SupportQueryDto) {
    return this.service.customerTickets(user, query);
  }
  @Post() create(@CurrentUser() user: AuthUser, @Body() dto: CreateTicketDto) {
    return this.service.createTicket(user, dto);
  }
  @Get(':id') detail(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.customerTicket(user, id);
  }
  @Post(':id/messages') message(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TicketMessageDto,
  ) {
    return this.service.addMessage(user, id, dto);
  }
}

@ApiTags('admin-support')
@Controller('admin/support')
@Roles('ADMIN')
export class AdminSupportController {
  constructor(private readonly service: AftercareService) {}
  @Get() list(@Query() query: SupportQueryDto) {
    return this.service.adminTickets(query);
  }
  @Get(':id') detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.adminTicket(id);
  }
  @Patch(':id') update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTicketDto,
  ) {
    return this.service.updateTicket(user, id, dto);
  }
  @Post(':id/messages') message(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TicketMessageDto,
  ) {
    return this.service.addMessage(user, id, dto);
  }
}
