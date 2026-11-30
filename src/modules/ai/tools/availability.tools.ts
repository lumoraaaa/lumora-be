import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import {
  AvailabilityService,
  parseStudioHours,
} from '../../availability/availability.service.js';
import type { AvailabilityDayView, ToolDefinition } from '../ai.types.js';
import {
  addDays,
  dateLabel,
  daysBetween,
  minutesOfDay,
  parseYmd,
  timeLabel,
  vietnamDate,
  vietnamIso,
  WEEKDAY_KEYS,
  weekdayOf,
} from '../time.js';
import type { CatalogTools } from './catalog.tools.js';
import type { StudioTools } from './studio.tools.js';

const ymd = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải có dạng YYYY-MM-DD.')
  .refine((value) => parseYmd(value) !== null, 'Ngày không hợp lệ.');

const schema = z.object({
  packageId: z.uuid(),
  dateFrom: ymd.describe('Ngày đầu (YYYY-MM-DD) theo lịch trong phần NGÀY.'),
  dateTo: ymd
    .optional()
    .describe(
      'Ngày cuối, tối đa 6 ngày sau dateFrom. Bỏ trống = chỉ dateFrom.',
    ),
  timeOfDay: z.enum(['morning', 'afternoon', 'evening']).optional(),
  preferredStartTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional()
    .describe('Giờ khách mong muốn, HH:mm; dùng để ưu tiên khung gần nhất.'),
  maxSlotsPerDay: z.number().int().min(1).max(12).default(6),
});

const MAX_SPAN_DAYS = 6;
const LOOKAHEAD_DAYS_FOR_NEXT = 14;

function inTimeOfDay(
  minute: number,
  timeOfDay?: 'morning' | 'afternoon' | 'evening',
) {
  if (!timeOfDay) return true;
  if (timeOfDay === 'morning') return minute < 12 * 60;
  if (timeOfDay === 'afternoon') return minute >= 12 * 60 && minute < 17 * 60;
  return minute >= 17 * 60;
}

@Injectable()
export class AvailabilityTools {
  constructor(private readonly availability: AvailabilityService) {}

  definitions(catalog: CatalogTools, studio: StudioTools): ToolDefinition[] {
    const checkAvailability: ToolDefinition<z.infer<typeof schema>> = {
      name: 'check_availability',
      label: 'Đang kiểm tra lịch trống…',
      description:
        'Kiểm tra khung giờ còn trống của một gói trong một ngày hoặc một khoảng tối đa 7 ngày, có thể lọc buổi sáng/chiều/tối. Mỗi ngày có trạng thái AVAILABLE, STUDIO_CLOSED (studio nghỉ) hoặc FULLY_BOOKED (kín lịch). Nếu khoảng ngày không còn chỗ, trả thêm nextAvailable. Dùng cả để tìm giờ thay thế.',
      schema,
      audience: 'public',
      run: async (input, context) => {
        const today = vietnamDate(context.now);
        const dateTo = input.dateTo ?? input.dateFrom;
        if (input.dateFrom < today)
          return {
            ok: false,
            error: {
              code: 'OUT_OF_RANGE',
              message: `Ngày đã qua. Hôm nay là ${dateLabel(today)}.`,
              retryable: true,
            },
          };
        if (
          dateTo < input.dateFrom ||
          daysBetween(input.dateFrom, dateTo) > MAX_SPAN_DAYS
        )
          return {
            ok: false,
            error: {
              code: 'OUT_OF_RANGE',
              message:
                'Khoảng ngày cần từ 1 đến 7 ngày, dateTo không trước dateFrom.',
              retryable: true,
            },
          };
        const lastDay = addDays(today, context.settings.maxLookaheadDays);
        if (dateTo > lastDay)
          return {
            ok: false,
            error: {
              code: 'OUT_OF_RANGE',
              message: `Chỉ tra cứu được lịch đến ${dateLabel(lastDay)}.`,
              retryable: true,
            },
          };

        const servicePackage = await catalog.findPackage(input.packageId);
        const studioInfo = await studio.info();
        const hours =
          studioInfo.openingHours && typeof studioInfo.openingHours === 'object'
            ? (studioInfo.openingHours as Record<string, unknown>)
            : {};

        const scanDay = async (date: string): Promise<AvailabilityDayView> => {
          const result = await this.availability.get({
            packageId: input.packageId,
            date,
          });
          let slots = result.slots
            .map((slot) => ({
              startAt: new Date(slot.startAt),
              endAt: new Date(slot.endAt),
            }))
            .filter((slot) =>
              inTimeOfDay(minutesOfDay(slot.startAt), input.timeOfDay),
            );
          if (input.preferredStartTime) {
            const [h, m] = input.preferredStartTime.split(':').map(Number);
            const target = h * 60 + m;
            slots = [...slots]
              .sort(
                (a, b) =>
                  Math.abs(minutesOfDay(a.startAt) - target) -
                  Math.abs(minutesOfDay(b.startAt) - target),
              )
              .slice(0, input.maxSlotsPerDay)
              .sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
          } else slots = slots.slice(0, input.maxSlotsPerDay);
          const closed =
            parseStudioHours(hours[WEEKDAY_KEYS[weekdayOf(date)]]) === null;
          return {
            date,
            label: dateLabel(date),
            status: slots.length
              ? 'AVAILABLE'
              : closed
                ? 'STUDIO_CLOSED'
                : 'FULLY_BOOKED',
            slots: slots.map((slot) => ({
              startAt: slot.startAt.toISOString(),
              endAt: slot.endAt.toISOString(),
              label: `${timeLabel(slot.startAt)}–${timeLabel(slot.endAt)}`,
            })),
          };
        };

        const days: AvailabilityDayView[] = [];
        for (let date = input.dateFrom; date <= dateTo; date = addDays(date, 1))
          days.push(await scanDay(date));

        let nextAvailable:
          { date: string; label: string; firstSlot: string } | undefined;
        if (!days.some((day) => day.status === 'AVAILABLE')) {
          for (let offset = 1; offset <= LOOKAHEAD_DAYS_FOR_NEXT; offset += 1) {
            const date = addDays(dateTo, offset);
            if (date > lastDay) break;
            const day = await scanDay(date);
            if (day.status === 'AVAILABLE') {
              nextAvailable = {
                date,
                label: day.label,
                firstSlot: day.slots[0].label,
              };
              days.push(day);
              break;
            }
          }
        }

        const bookingUrl = `/booking?package=${encodeURIComponent(servicePackage.slug)}&date=${
          (days.find((day) => day.status === 'AVAILABLE') ?? days[0]).date
        }`;
        return {
          ok: true,
          data: {
            package: { id: servicePackage.id, name: servicePackage.name },
            durationMinutes: servicePackage.durationMinutes,
            days: days.map((day) => ({
              ...day,
              slots: day.slots.map((slot) => ({
                label: slot.label,
                startAt: vietnamIso(new Date(slot.startAt)),
              })),
            })),
            nextAvailable,
            note: 'Khung giờ chỉ mang tính tham khảo; giờ chỉ được giữ khi khách xác nhận đặt lịch.',
          },
          ui: [
            {
              v: 1,
              type: 'time_slots',
              package: {
                id: servicePackage.id,
                slug: servicePackage.slug,
                name: servicePackage.name,
              },
              durationMinutes: servicePackage.durationMinutes,
              days,
              bookingUrl,
            },
          ],
        };
      },
      updateState: (input, result, state) => {
        if (!result.ok) return state;
        const data = result.data as { package: { id: string; name: string } };
        return {
          ...state,
          packageId: data.package.id,
          packageName: data.package.name,
          date: input.dateFrom,
        };
      },
    };
    return [checkAvailability];
  }
}
