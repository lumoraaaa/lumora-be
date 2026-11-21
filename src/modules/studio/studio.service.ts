import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import type { UpdateStudioDto } from './studio.dto.js';

@Injectable()
export class StudioService {
  constructor(private readonly prisma: PrismaService) {}

  async get() {
    return (
      (await this.prisma.studioSettings.findUnique({
        where: { id: 'lumora' },
      })) ?? {
        id: 'lumora',
        name: 'Lumora',
        serviceAreas: [],
        bookingBufferMinutes: 0,
        rescheduleCutoffHours: 0,
      }
    );
  }

  update(dto: UpdateStudioDto) {
    const data = {
      ...dto,
      name: dto.name?.trim(),
      openingHours: dto.openingHours as Prisma.InputJsonValue | undefined,
    };
    return this.prisma.studioSettings.upsert({
      where: { id: 'lumora' },
      create: { id: 'lumora', ...data },
      update: data,
    });
  }
}
