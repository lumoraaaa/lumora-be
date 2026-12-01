import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import {
  DEFAULT_CANCELLATION_TIERS,
  normalizeTiers,
  readTiers,
} from '../bookings/cancellation-policy.js';
import type { UpdateStudioDto } from './studio.dto.js';

@Injectable()
export class StudioService {
  constructor(private readonly prisma: PrismaService) {}

  async get() {
    const studio = await this.prisma.studioSettings.findUnique({
      where: { id: 'lumora' },
    });
    if (!studio)
      return {
        id: 'lumora',
        name: 'Lumora',
        branches: [],
        serviceAreas: [],
        bookingBufferMinutes: 0,
        rescheduleCutoffHours: 0,
        cancellationTiers: DEFAULT_CANCELLATION_TIERS,
      };
    return {
      ...studio,
      cancellationTiers: readTiers(studio.cancellationTiers),
    };
  }

  update(dto: UpdateStudioDto) {
    const data = {
      ...dto,
      name: dto.name?.trim(),
      branches: dto.branches?.map((branch) => ({
        id: branch.id,
        name: branch.name.trim(),
        address: branch.address.trim(),
      })) as Prisma.InputJsonValue | undefined,
      openingHours: dto.openingHours as Prisma.InputJsonValue | undefined,
      cancellationTiers:
        dto.cancellationTiers === undefined
          ? undefined
          : (normalizeTiers(dto.cancellationTiers) as Prisma.InputJsonValue),
    };
    return this.prisma.studioSettings.upsert({
      where: { id: 'lumora' },
      create: { id: 'lumora', ...data },
      update: data,
    });
  }
}
