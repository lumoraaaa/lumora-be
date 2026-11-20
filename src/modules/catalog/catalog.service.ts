import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AdminTableQueryDto } from '../admin-table.dto.js';
import type {
  CreateAddOnDto,
  CreateCategoryDto,
  CreatePackageDto,
  ListPackagesDto,
  UpdateCategoryDto,
  UpdateAddOnDto,
  UpdatePackageDto,
} from './catalog.dto.js';

const categorySelect = { id: true, slug: true, name: true } as const;
const publicAddOns = {
  where: { isActive: true },
  orderBy: [{ sortOrder: 'asc' as const }, { name: 'asc' as const }],
};

@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService) {}

  publicCategories() {
    return this.prisma.serviceCategory.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  allCategories() {
    return this.prisma.serviceCategory.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  async queryCategories(query: AdminTableQueryDto) {
    const q = query.q?.trim();
    const where: Prisma.ServiceCategoryWhereInput = {
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { slug: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(query.status === 'active'
        ? { isActive: true }
        : query.status === 'inactive'
          ? { isActive: false }
          : {}),
    };
    const sort = ['name', 'slug', 'sortOrder', 'createdAt'].includes(
      query.sort ?? '',
    )
      ? query.sort!
      : 'sortOrder';
    const orderBy = {
      [sort]: query.order,
    } as Prisma.ServiceCategoryOrderByWithRelationInput;
    const [rows, total] = await Promise.all([
      this.prisma.serviceCategory.findMany({
        where,
        orderBy: [orderBy, { id: 'asc' }],
        skip: (query.page - 1) * query.perPage,
        take: query.perPage,
      }),
      this.prisma.serviceCategory.count({ where }),
    ]);
    return { rows, total };
  }

  async createCategory(dto: CreateCategoryDto) {
    try {
      return await this.prisma.serviceCategory.create({ data: dto });
    } catch (error) {
      this.uniqueOrThrow(error, 'Category slug already in use');
    }
  }

  async updateCategory(id: string, dto: UpdateCategoryDto) {
    await this.requireCategory(id);
    try {
      return await this.prisma.serviceCategory.update({
        where: { id },
        data: dto,
      });
    } catch (error) {
      this.uniqueOrThrow(error, 'Category slug already in use');
    }
  }

  publicPackages(query: ListPackagesDto) {
    if (
      query.minPrice !== undefined &&
      query.maxPrice !== undefined &&
      query.minPrice > query.maxPrice
    ) {
      throw new BadRequestException('minPrice cannot exceed maxPrice');
    }
    return this.prisma.servicePackage.findMany({
      where: {
        status: 'PUBLISHED',
        category: {
          isActive: true,
          ...(query.category ? { slug: query.category } : {}),
        },
        ...(query.q
          ? {
              OR: [
                { name: { contains: query.q, mode: 'insensitive' as const } },
                {
                  summary: { contains: query.q, mode: 'insensitive' as const },
                },
              ],
            }
          : {}),
        ...(query.minPrice !== undefined || query.maxPrice !== undefined
          ? {
              priceVnd: { gte: query.minPrice, lte: query.maxPrice },
            }
          : {}),
      },
      include: { category: { select: categorySelect }, addOns: publicAddOns },
      orderBy: [{ priceVnd: 'asc' }, { name: 'asc' }],
    });
  }

  async publicPackage(slug: string) {
    const item = await this.prisma.servicePackage.findFirst({
      where: { slug, status: 'PUBLISHED', category: { isActive: true } },
      include: { category: { select: categorySelect }, addOns: publicAddOns },
    });
    if (!item) throw new NotFoundException('Package not found');
    return item;
  }

  allPackages() {
    return this.prisma.servicePackage.findMany({
      include: { category: { select: categorySelect } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async queryPackages(query: AdminTableQueryDto) {
    const q = query.q?.trim();
    const where: Prisma.ServicePackageWhereInput = {
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { slug: { contains: q, mode: 'insensitive' } },
              { summary: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(query.status === 'DRAFT' ||
      query.status === 'PUBLISHED' ||
      query.status === 'ARCHIVED'
        ? { status: query.status }
        : {}),
      ...(query.category ? { categoryId: query.category } : {}),
    };
    const sort = ['name', 'priceVnd', 'createdAt', 'status'].includes(
      query.sort ?? '',
    )
      ? query.sort!
      : 'createdAt';
    const orderBy = {
      [sort]: query.order,
    } as Prisma.ServicePackageOrderByWithRelationInput;
    const [rows, total] = await Promise.all([
      this.prisma.servicePackage.findMany({
        where,
        include: { category: { select: categorySelect } },
        orderBy: [orderBy, { id: 'asc' }],
        skip: (query.page - 1) * query.perPage,
        take: query.perPage,
      }),
      this.prisma.servicePackage.count({ where }),
    ]);
    return { rows, total };
  }

  async getPackage(id: string) {
    const item = await this.prisma.servicePackage.findUnique({
      where: { id },
      include: { category: { select: categorySelect } },
    });
    if (!item) throw new NotFoundException('Package not found');
    return item;
  }

  async createPackage(dto: CreatePackageDto) {
    this.validateCounts(dto.editedPhotoCount, dto.deliveredPhotoCount);
    const category = await this.requireCategory(dto.categoryId);
    if (dto.status === 'PUBLISHED' && !category.isActive)
      throw new BadRequestException('Cannot publish in an inactive category');
    try {
      return await this.prisma.servicePackage.create({
        data: dto,
        include: { category: { select: categorySelect } },
      });
    } catch (error) {
      this.uniqueOrThrow(error, 'Package slug already in use');
    }
  }

  async updatePackage(id: string, dto: UpdatePackageDto) {
    const current = await this.getPackage(id);
    this.validateCounts(
      dto.editedPhotoCount ?? current.editedPhotoCount,
      dto.deliveredPhotoCount ?? current.deliveredPhotoCount,
    );
    const category = await this.requireCategory(
      dto.categoryId ?? current.categoryId,
    );
    if ((dto.status ?? current.status) === 'PUBLISHED' && !category.isActive) {
      throw new BadRequestException('Cannot publish in an inactive category');
    }
    try {
      return await this.prisma.servicePackage.update({
        where: { id },
        data: dto,
        include: { category: { select: categorySelect } },
      });
    } catch (error) {
      this.uniqueOrThrow(error, 'Package slug already in use');
    }
  }

  async addOns(packageId: string) {
    await this.getPackage(packageId);
    return this.prisma.serviceAddOn.findMany({
      where: { packageId },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  async createAddOn(packageId: string, dto: CreateAddOnDto) {
    await this.getPackage(packageId);
    const name = dto.name.trim();
    if (name.length < 2)
      throw new BadRequestException('Tên dịch vụ bổ sung cần ít nhất 2 ký tự.');
    return this.prisma.serviceAddOn.create({
      data: {
        ...dto,
        packageId,
        name,
        description: dto.description?.trim() || null,
      },
    });
  }

  async updateAddOn(packageId: string, id: string, dto: UpdateAddOnDto) {
    const existing = await this.prisma.serviceAddOn.findFirst({
      where: { id, packageId },
      select: { id: true },
    });
    if (!existing)
      throw new NotFoundException('Không tìm thấy dịch vụ bổ sung.');
    const name = dto.name?.trim();
    if (name !== undefined && name.length < 2)
      throw new BadRequestException('Tên dịch vụ bổ sung cần ít nhất 2 ký tự.');
    return this.prisma.serviceAddOn.update({
      where: { id },
      data: {
        ...dto,
        ...(name !== undefined ? { name } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description.trim() || null }
          : {}),
      },
    });
  }

  private async requireCategory(id: string) {
    const category = await this.prisma.serviceCategory.findUnique({
      where: { id },
    });
    if (!category) throw new NotFoundException('Category not found');
    return category;
  }

  private validateCounts(edited: number, delivered: number): void {
    if (edited > delivered)
      throw new BadRequestException(
        'Edited photos cannot exceed delivered photos',
      );
  }

  private uniqueOrThrow(error: unknown, message: string): never {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'P2002'
    ) {
      throw new ConflictException(message);
    }
    throw error;
  }
}
