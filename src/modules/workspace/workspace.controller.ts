import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import {
  CreateChecklistItemDto,
  CreateMessageDto,
  CustomerRevisionDto,
  CustomerAlbumQueryDto,
  SubmitSelectionDto,
  UpdateBriefDto,
  UpdateChecklistItemDto,
} from './workspace.dto.js';
import { WorkspaceService } from './workspace.service.js';

/**
 * Shared project workspace for one shoot. Admins, the assigned photographer and
 * the booking's customer use the same endpoints; the service decides what each
 * of them may see and do.
 */
@ApiTags('shoot-workspace')
@Controller('shoots/:id')
@Roles('ADMIN', 'PHOTOGRAPHER', 'CUSTOMER')
export class WorkspaceController {
  constructor(private readonly workspace: WorkspaceService) {}

  @Get() overview(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.workspace.overview(user, id);
  }

  @Patch('brief') brief(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBriefDto,
  ) {
    return this.workspace.updateBrief(user, id, dto);
  }

  @Get('checklist') checklist(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.workspace.checklist(user, id);
  }

  @Post('checklist/template') template(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.workspace.applyChecklistTemplate(user, id);
  }

  @Post('checklist') addChecklist(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateChecklistItemDto,
  ) {
    return this.workspace.addChecklistItem(user, id, dto);
  }

  @Patch('checklist/:itemId') updateChecklist(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() dto: UpdateChecklistItemDto,
  ) {
    return this.workspace.updateChecklistItem(user, id, itemId, dto);
  }

  @Delete('checklist/:itemId') removeChecklist(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
  ) {
    return this.workspace.removeChecklistItem(user, id, itemId);
  }

  @Get('messages') messages(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.workspace.messages(user, id);
  }

  @Post('messages') postMessage(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateMessageDto,
  ) {
    return this.workspace.postMessage(user, id, dto);
  }

  @Get('activity') activity(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.workspace.activity(user, id);
  }

  @Get('photos') photos(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.workspace.photos(user, id);
  }

  @Get('photos/:photoId/download') download(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
  ) {
    return this.workspace.downloadPhoto(user, id, photoId);
  }

  @Put('selection') selection(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SubmitSelectionDto,
  ) {
    return this.workspace.submitSelection(user, id, dto);
  }

  @Post('photos/:photoId/revision') revision(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
    @Body() dto: CustomerRevisionDto,
  ) {
    return this.workspace.requestRevision(user, id, photoId, dto.note);
  }

  @Post('approve') approve(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.workspace.approveDelivery(user, id);
  }
}

@ApiTags('customer-albums')
@Roles('CUSTOMER')
@Controller('me/albums')
export class CustomerAlbumsController {
  constructor(private readonly workspace: WorkspaceService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: CustomerAlbumQueryDto) {
    return this.workspace.customerAlbums(user, query);
  }
}
