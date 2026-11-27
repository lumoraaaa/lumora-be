import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { AvailabilityQueryDto } from './availability.dto.js';

const WEEKDAYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
] as const;
const RESERVED_STATUSES = [
  'ASSIGNED',
  'DEPOSIT_PAID',
  'CONFIRMED',
  'IN_PROGRESS',
  'SHOT',
  'PHOTO_SELECTION',
  'EDITING',
  'DELIVERED',
] as const;
const MINUTE = 60_000;
const VIETNAM_OFFSET = 7 * 60 * MINUTE;

type Interval = { startAt: Date; endAt: Date };
type PhotographerSchedule = {
  id?: string;
  weeklyHours: { startMinute: number; endMinute: number }[];
  timeBlocks: Interval[];
  shoots: Interval[];
  holds?: Interval[];
  /** Daily shoot cap and how many shoots the photographer already has that day. */
  maxShootsPerDay?: number;
  shootsToday?: number;
};

export function bufferedInterval(
  startAt: Date,
  endAt: Date,
  bufferMinutes: number,
) {
  return {
    startAt: new Date(
      startAt.getTime() - Math.ceil(bufferMinutes / 2) * MINUTE,
    ),
    endAt: new Date(endAt.getTime() + Math.floor(bufferMinutes / 2) * MINUTE),
  };
}

export function parseStudioHours(
  value: unknown,
): { start: number; end: number } | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const [, sh, sm, eh, em] = match.map(Number);
  if (sh > 23 || eh > 23 || sm > 59 || em > 59) return null;
  const start = sh * 60 + sm;
  const end = eh * 60 + em;
  return end > start ? { start, end } : null;
}

export function calculateAvailableSlots(input: {
  dayStartUtc: Date;
  durationMinutes: number;
  studioHours: { start: number; end: number } | null;
  bufferMinutes: number;
  photographers: PhotographerSchedule[];
  now: Date;
}) {
  const {
    dayStartUtc,
    durationMinutes,
    studioHours,
    bufferMinutes,
    photographers,
    now,
  } = input;
  if (!studioHours || durationMinutes <= 0) return [];
  const slots: {
    startAt: string;
    endAt: string;
    availablePhotographers: number;
    availablePhotographerIds: string[];
  }[] = [];
  for (
    let startMinute = Math.ceil(studioHours.start / 30) * 30;
    startMinute + durationMinutes <= studioHours.end;
    startMinute += 30
  ) {
    const startAt = new Date(dayStartUtc.getTime() + startMinute * MINUTE);
    if (startAt <= now) continue;
    const endAt = new Date(startAt.getTime() + durationMinutes * MINUTE);
    const proposedHold = bufferedInterval(startAt, endAt, bufferMinutes);
    const available = photographers.filter(
      (person) =>
        (person.maxShootsPerDay === undefined ||
          (person.shootsToday ?? 0) < person.maxShootsPerDay) &&
        person.weeklyHours.some(
          (shift) =>
            shift.startMinute <= startMinute &&
            startMinute + durationMinutes <= shift.endMinute,
        ) &&
        !person.timeBlocks.some(
          (block) => startAt < block.endAt && endAt > block.startAt,
        ) &&
        !person.shoots.some(
          (shoot) =>
            startAt.getTime() <
              shoot.endAt.getTime() + bufferMinutes * MINUTE &&
            endAt.getTime() + bufferMinutes * MINUTE > shoot.startAt.getTime(),
        ) &&
        !person.holds?.some(
          (hold) =>
            proposedHold.startAt < hold.endAt &&
            proposedHold.endAt > hold.startAt,
        ),
    );
    if (available.length > 0) {
      slots.push({
        startAt: startAt.toISOString(),
        endAt: endAt.toISOString(),
        availablePhotographers: available.length,
        availablePhotographerIds: available.flatMap((person) =>
          person.id ? [person.id] : [],
        ),
      });
    }
  }
  return slots;
}

@Injectable()
export class AvailabilityService {
  constructor(private readonly prisma: PrismaService) {}

  async get(query: AvailabilityQueryDto) {
    const result = await this.calculate(query);
    return {
      ...result,
      slots: result.slots.map(
        ({ availablePhotographerIds: _ids, ...slot }) => slot,
      ),
    };
  }

  async getAdmin(query: AvailabilityQueryDto) {
    const result = await this.calculate(query);
    const people = await this.prisma.photographerProfile.findMany({
      where: {
        id: {
          in: [
            ...new Set(
              result.slots.flatMap((slot) => slot.availablePhotographerIds),
            ),
          ],
        },
      },
      select: { id: true, displayName: true },
    });
    const names = new Map(
      people.map((person) => [person.id, person.displayName]),
    );
    return {
      ...result,
      slots: result.slots.map(({ availablePhotographerIds, ...slot }) => ({
        ...slot,
        photographers: availablePhotographerIds.map((id) => ({
          id,
          displayName: names.get(id) ?? 'Nhiếp ảnh gia',
        })),
      })),
    };
  }

  private async calculate(query: AvailabilityQueryDto) {
    const { packageId, date } = query;
    const [year, month, day] = date.split('-').map(Number);
    const dateAtUtc = new Date(Date.UTC(year, month - 1, day));
    if (dateAtUtc.toISOString().slice(0, 10) !== date) {
      throw new BadRequestException('Ngày không hợp lệ.');
    }
    const weekday = dateAtUtc.getUTCDay();
    const dayStartUtc = new Date(dateAtUtc.getTime() - VIETNAM_OFFSET);
    const dayEndUtc = new Date(dayStartUtc.getTime() + 24 * 60 * MINUTE);
    const maximumBuffer = 180 * MINUTE;
    const now = new Date();
    const [servicePackage, studio, photographers] = await Promise.all([
      this.prisma.servicePackage.findFirst({
        where: {
          id: packageId,
          status: 'PUBLISHED',
          category: { isActive: true },
        },
        select: { id: true, durationMinutes: true },
      }),
      this.prisma.studioSettings.findUnique({ where: { id: 'lumora' } }),
      this.prisma.photographerProfile.findMany({
        where: {
          isAvailable: true,
          user: { status: 'ACTIVE' },
          weeklyHours: { some: { weekday } },
        },
        select: {
          id: true,
          displayName: true,
          maxShootsPerDay: true,
          weeklyHours: {
            where: { weekday },
            select: { startMinute: true, endMinute: true },
          },
          timeBlocks: {
            where: { startAt: { lt: dayEndUtc }, endAt: { gt: dayStartUtc } },
            select: { startAt: true, endAt: true },
          },
          shoots: {
            where: {
              OR: [
                { status: { in: [...RESERVED_STATUSES] } },
                {
                  status: 'RESCHEDULE_REQUESTED',
                  OR: [
                    {
                      holdExpiresAt: { gt: now },
                      rescheduleRequests: {
                        some: {
                          status: 'PENDING',
                          previousStatus: 'PENDING_DEPOSIT',
                        },
                      },
                    },
                    {
                      rescheduleRequests: {
                        some: {
                          status: 'PENDING',
                          previousStatus: { in: ['DEPOSIT_PAID', 'CONFIRMED'] },
                        },
                      },
                    },
                  ],
                },
              ],
              startAt: { lt: new Date(dayEndUtc.getTime() + maximumBuffer) },
              endAt: { gt: new Date(dayStartUtc.getTime() - maximumBuffer) },
            },
            select: { startAt: true, endAt: true },
          },
        },
      }),
    ]);
    if (!servicePackage)
      throw new NotFoundException('Không tìm thấy gói chụp công khai.');
    const holds = await this.prisma.resourceHold.findMany({
      where: {
        resourceKey: {
          in: photographers.map((person) => `PHOTOGRAPHER:${person.id}`),
        },
        releasedAt: null,
        expiresAt: { gt: now },
        startAt: { lt: new Date(dayEndUtc.getTime() + maximumBuffer) },
        endAt: { gt: new Date(dayStartUtc.getTime() - maximumBuffer) },
      },
      select: { resourceKey: true, startAt: true, endAt: true },
    });
    const daily = await this.prisma.shootBooking.groupBy({
      by: ['photographerId'],
      where: {
        photographerId: { in: photographers.map((person) => person.id) },
        startAt: { gte: dayStartUtc, lt: dayEndUtc },
        OR: [
          {
            status: {
              in: [
                ...RESERVED_STATUSES,
                'PHOTO_SELECTION',
                'RESCHEDULE_REQUESTED',
              ],
            },
          },
          { status: 'PENDING_DEPOSIT', holdExpiresAt: { gt: now } },
        ],
      },
      _count: { _all: true },
    });
    const dailyCount = new Map(
      daily.map((row) => [row.photographerId, row._count._all]),
    );
    const holdsByResource = new Map<string, Interval[]>();
    for (const hold of holds) {
      const list = holdsByResource.get(hold.resourceKey) ?? [];
      list.push(hold);
      holdsByResource.set(hold.resourceKey, list);
    }
    const openingHours = studio?.openingHours;
    const dayHours =
      openingHours &&
      typeof openingHours === 'object' &&
      !Array.isArray(openingHours)
        ? (openingHours as Record<string, unknown>)[WEEKDAYS[weekday]]
        : null;
    return {
      packageId,
      date,
      durationMinutes: servicePackage.durationMinutes,
      bookingBufferMinutes: studio?.bookingBufferMinutes ?? 0,
      slots: calculateAvailableSlots({
        dayStartUtc,
        durationMinutes: servicePackage.durationMinutes,
        studioHours: parseStudioHours(dayHours),
        bufferMinutes: studio?.bookingBufferMinutes ?? 0,
        photographers: photographers.map((person) => ({
          ...person,
          holds: holdsByResource.get(`PHOTOGRAPHER:${person.id}`) ?? [],
          shootsToday: dailyCount.get(person.id) ?? 0,
        })),
        now,
      }),
    };
  }
}
