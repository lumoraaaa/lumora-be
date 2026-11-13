import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser, Public, Roles } from '../auth/auth.decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import {
  ArticleQueryDto,
  ArticleStatusDto,
  ArticleUploadDto,
  CreateArticleDto,
  UpdateArticleDto,
} from './articles.dto.js';
import { ArticlesService } from './articles.service.js';

@ApiTags('articles')
@Controller('articles')
@Public()
export class PublicArticlesController {
  constructor(private readonly articles: ArticlesService) {}
  @Get() list(@Query() query: ArticleQueryDto) {
    return this.articles.listPublic(query);
  }
  @Get('media/:id') async media(
    @Param('id', ParseUUIDPipe) id: string,
    @Res() response: Response,
  ) {
    const image = await this.articles.media(id);
    response.setHeader('Cache-Control', 'public, max-age=86400, immutable');
    response.setHeader('Content-Type', image.contentType);
    return response.send(image.bytes);
  }
  @Get(':slug') detail(@Param('slug') slug: string) {
    return this.articles.publicDetail(slug);
  }
}

@ApiTags('articles-admin')
@Controller('admin/articles')
@Roles('ADMIN')
export class AdminArticlesController {
  constructor(private readonly articles: ArticlesService) {}
  @Get() list(@Query() query: ArticleQueryDto) {
    return this.articles.listAdmin(query);
  }
  @Get(':id') detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.articles.adminDetail(id);
  }
  @Post() create(@CurrentUser() user: AuthUser, @Body() dto: CreateArticleDto) {
    return this.articles.create(user, dto);
  }
  @Patch(':id') update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateArticleDto,
  ) {
    return this.articles.update(id, dto);
  }
  @Patch(':id/status') setStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ArticleStatusDto,
  ) {
    return this.articles.setStatus(id, dto.status);
  }
  @Delete(':id') remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.articles.remove(id);
  }
  @Post(':id/assets/upload-url') startUpload(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ArticleUploadDto,
  ) {
    return this.articles.startUpload(id, dto);
  }
  @Post(':id/assets/:assetId/complete') completeUpload(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('assetId', ParseUUIDPipe) assetId: string,
  ) {
    return this.articles.completeUpload(id, assetId);
  }
}
