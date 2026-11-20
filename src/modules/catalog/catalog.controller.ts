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
import { Public, Roles } from '../auth/auth.decorators.js';
import { CatalogService } from './catalog.service.js';
import { AdminTableQueryDto } from '../admin-table.dto.js';
import {
  CreateCategoryDto,
  CreateAddOnDto,
  CreatePackageDto,
  ListPackagesDto,
  UpdateCategoryDto,
  UpdateAddOnDto,
  UpdatePackageDto,
} from './catalog.dto.js';

@ApiTags('catalog')
@Controller()
@Public()
export class PublicCatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('categories')
  categories() {
    return this.catalog.publicCategories();
  }

  @Get('packages')
  packages(@Query() query: ListPackagesDto) {
    return this.catalog.publicPackages(query);
  }

  @Get('packages/:slug')
  package(@Param('slug') slug: string) {
    return this.catalog.publicPackage(slug);
  }
}

@ApiTags('catalog-admin')
@Controller('admin')
@Roles('ADMIN')
export class AdminCatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('categories')
  categories() {
    return this.catalog.allCategories();
  }

  @Get('categories/table')
  categoriesTable(@Query() query: AdminTableQueryDto) {
    return this.catalog.queryCategories(query);
  }

  @Post('categories')
  createCategory(@Body() dto: CreateCategoryDto) {
    return this.catalog.createCategory(dto);
  }

  @Patch('categories/:id')
  updateCategory(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.catalog.updateCategory(id, dto);
  }

  @Get('packages')
  packages() {
    return this.catalog.allPackages();
  }

  @Get('packages/table')
  packagesTable(@Query() query: AdminTableQueryDto) {
    return this.catalog.queryPackages(query);
  }

  @Get('packages/:id')
  package(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.getPackage(id);
  }

  @Post('packages')
  createPackage(@Body() dto: CreatePackageDto) {
    return this.catalog.createPackage(dto);
  }

  @Patch('packages/:id')
  updatePackage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePackageDto,
  ) {
    return this.catalog.updatePackage(id, dto);
  }

  @Get('packages/:id/add-ons')
  addOns(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.addOns(id);
  }

  @Post('packages/:id/add-ons')
  createAddOn(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateAddOnDto,
  ) {
    return this.catalog.createAddOn(id, dto);
  }

  @Patch('packages/:id/add-ons/:addOnId')
  updateAddOn(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('addOnId', ParseUUIDPipe) addOnId: string,
    @Body() dto: UpdateAddOnDto,
  ) {
    return this.catalog.updateAddOn(id, addOnId, dto);
  }
}
