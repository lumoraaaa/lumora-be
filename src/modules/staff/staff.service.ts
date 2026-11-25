import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { AuthService } from '../auth/auth.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AdminTableQueryDto } from '../admin-table.dto.js';
import type {
  CreatePhotographerDto,
  EquipmentDto,
  UpdateEquipmentDto,
  UpdatePhotographerDto,
  SetPhotographerStatusDto,
} from './staff.dto.js';
import { photographerStats } from '../shoots/photographer-stats.js';

const clean = (values?: string[]) =>
  values === undefined
    ? undefined
    : [...new Set(values.map((value) => value.trim()).filter(Boolean))];

const includeProfile = {
  equipment: {
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  },
  user: {
    select: {
      id: true,
      email: true,
      name: true,
      status: true,
      createdAt: true,
    },
  },
} satisfies Prisma.PhotographerProfileInclude;

@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
  ) {}

  list() {
    return this.prisma.photographerProfile.findMany({
      include: includeProfile,
      orderBy: { createdAt: 'desc' },
    });
  }

  async queryList(query: AdminTableQueryDto) {
    const q = query.q?.trim();
    const where: Prisma.PhotographerProfileWhereInput = {
      ...(q
        ? {
            OR: [
              { displayName: { contains: q, mode: 'insensitive' } },
              { user: { name: { contains: q, mode: 'insensitive' } } },
              { user: { email: { contains: q, mode: 'insensitive' } } },
            ],
          }
        : {}),
      ...(query.status === 'available'
        ? { isAvailable: true }
        : query.status === 'unavailable'
          ? { isAvailable: false }
          : query.status === 'INVITED' ||
              query.status === 'ACTIVE' ||
              query.status === 'SUSPENDED'
            ? { user: { status: query.status } }
            : {}),
    };
    const sort = ['displayName', 'experienceYears', 'createdAt'].includes(
      query.sort ?? '',
    )
      ? query.sort!
      : 'createdAt';
    const orderBy = {
      [sort]: query.order,
    } as Prisma.PhotographerProfileOrderByWithRelationInput;
    const [rows, total] = await Promise.all([
      this.prisma.photographerProfile.findMany({
        where,
        include: includeProfile,
        orderBy: [orderBy, { id: 'asc' }],
        skip: (query.page - 1) * query.perPage,
        take: query.perPage,
      }),
      this.prisma.photographerProfile.count({ where }),
    ]);
    return { rows, total };
  }

  async getById(id: string) {
    const profile = await this.prisma.photographerProfile.findUnique({
      where: { id },
      include: includeProfile,
    });
    if (!profile) throw new NotFoundException('Photographer not found');
    return profile;
  }

  async getMine(userId: string) {
    const profile = await this.prisma.photographerProfile.findUnique({
      where: { userId },
      include: includeProfile,
    });
    if (!profile) throw new NotFoundException('Photographer profile not found');
    return profile;
  }

  async create(dto: CreatePhotographerDto) {
    const email = dto.email.trim().toLowerCase();
    try {
      const profile = await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            email,
            name: dto.name.trim(),
            role: 'PHOTOGRAPHER',
            status: 'INVITED',
          },
        });
        return tx.photographerProfile.create({
          data: {
            userId: user.id,
            displayName: dto.displayName.trim(),
            bio: dto.bio,
            styles: dto.styles ?? [],
            experienceYears: dto.experienceYears ?? 0,
          },
          include: includeProfile,
        });
      });
      await this.auth.sendStaffInvite(profile.userId, email);
      return profile;
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Email already in use');
      }
      throw error;
    }
  }

  async update(id: string, dto: UpdatePhotographerDto) {
    await this.getById(id);
    return this.prisma.photographerProfile.update({
      where: { id },
      data: {
        displayName: dto.displayName?.trim(),
        bio: dto.bio,
        styles: clean(dto.styles),
        experienceYears: dto.experienceYears,
        isAvailable: dto.isAvailable,
        headline: dto.headline?.trim(),
        specialties: clean(dto.specialties),
        serviceAreas: clean(dto.serviceAreas),
        maxShootsPerDay: dto.maxShootsPerDay,
      },
      include: includeProfile,
    });
  }

  async updateMine(userId: string, dto: UpdatePhotographerDto) {
    const profile = await this.getMine(userId);
    return this.update(profile.id, dto);
  }

  async setStatus(id: string, dto: SetPhotographerStatusDto) {
    if (dto.status !== 'ACTIVE' && dto.status !== 'SUSPENDED')
      throw new BadRequestException('Invalid status');
    const profile = await this.getById(id);
    if (profile.user.status === 'INVITED')
      throw new BadRequestException('Photographer has not accepted the invite');
    await this.prisma.user.update({
      where: { id: profile.userId },
      data: { status: dto.status },
    });
    return this.getById(id);
  }

  async resendInvite(id: string): Promise<{ ok: true }> {
    const profile = await this.getById(id);
    if (profile.user.status !== 'INVITED')
      throw new BadRequestException('Invite has already been accepted');
    await this.auth.sendStaffInvite(profile.userId, profile.user.email);
    return { ok: true };
  }

  async stats(profileId: string) {
    await this.getById(profileId);
    return photographerStats(this.prisma, profileId);
  }

  async myStats(userId: string) {
    const profile = await this.getMine(userId);
    return photographerStats(this.prisma, profile.id);
  }

  async addEquipment(userId: string, dto: EquipmentDto) {
    const profile = await this.getMine(userId);
    if (profile.equipment.length >= 40)
      throw new BadRequestException('Tối đa 40 thiết bị.');
    await this.prisma.photographerEquipment.create({
      data: {
        photographerId: profile.id,
        category: dto.category,
        name: dto.name.trim(),
        notes: dto.notes?.trim() || null,
        sortOrder: profile.equipment.length,
      },
    });
    return this.getMine(userId);
  }

  async updateEquipment(userId: string, id: string, dto: UpdateEquipmentDto) {
    const profile = await this.getMine(userId);
    const result = await this.prisma.photographerEquipment.updateMany({
      where: { id, photographerId: profile.id },
      data: {
        category: dto.category,
        name: dto.name?.trim(),
        notes: dto.notes === undefined ? undefined : dto.notes.trim() || null,
      },
    });
    if (!result.count) throw new NotFoundException('Không tìm thấy thiết bị.');
    return this.getMine(userId);
  }

  async removeEquipment(userId: string, id: string) {
    const profile = await this.getMine(userId);
    const result = await this.prisma.photographerEquipment.deleteMany({
      where: { id, photographerId: profile.id },
    });
    if (!result.count) throw new NotFoundException('Không tìm thấy thiết bị.');
    return this.getMine(userId);
  }
}
