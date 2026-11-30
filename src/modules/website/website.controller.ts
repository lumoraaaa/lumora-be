import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, Public, Roles } from '../auth/auth.decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import { WebsiteService } from './website.service.js';

@ApiTags('website')
@Controller('website/pages')
export class PublicWebsiteController {
  constructor(private readonly website: WebsiteService) {}
  @Public() @Get(':slug') page(@Param('slug') slug: string) {
    return this.website.publicPage(slug);
  }
  @Public() @Get() pages() {
    return this.website.pages();
  }
  @Public() @Get('global/settings') global() {
    return this.website.global();
  }
}

@ApiTags('website-admin')
@Controller('admin/website-builder')
@Roles('ADMIN')
export class AdminWebsiteController {
  constructor(private readonly website: WebsiteService) {}
  @Get('pages') pages() {
    return this.website.pages();
  }
  @Get('section-types') sectionTypes() {
    return this.website.sectionTypes();
  }
  @Get('global') global() {
    return this.website.global();
  }
  @Put('global') updateGlobal(@Body() body: unknown) {
    return this.website.updateGlobal(body);
  }
  @Get('pages/:slug/draft') draft(@Param('slug') slug: string) {
    return this.website.draft(slug);
  }
  @Put('pages/:slug/draft') save(
    @Param('slug') slug: string,
    @Body() body: { snapshot: unknown; expectedVersion: number },
  ) {
    return this.website.saveDraft(slug, body.snapshot, body.expectedVersion);
  }
  @Post('pages/:slug/publish') publish(
    @Param('slug') slug: string,
    @CurrentUser() user: AuthUser,
    @Body() body: { expectedVersion: number; note?: string },
  ) {
    return this.website.publish(slug, body.expectedVersion, user.id, body.note);
  }
  @Get('pages/:slug/revisions') revisions(@Param('slug') slug: string) {
    return this.website.revisions(slug);
  }
  @Get('pages/:slug/revisions/:version') revision(
    @Param('slug') slug: string,
    @Param('version', ParseIntPipe) version: number,
  ) {
    return this.website.revision(slug, version);
  }
  @Post('pages/:slug/revisions/:version/restore') restore(
    @Param('slug') slug: string,
    @Param('version', ParseIntPipe) version: number,
    @Body() body: { expectedVersion: number },
  ) {
    return this.website.restore(slug, version, body.expectedVersion);
  }
}
