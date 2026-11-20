import {
  calculateAvailableSlots,
  parseStudioHours,
} from './availability.service.js';

const dayStartUtc = new Date('2026-11-23T17:00:00.000Z'); // 24/11 tại Việt Nam
const shift = [{ startMinute: 9 * 60, endMinute: 18 * 60 }];
const resource = (
  shoots: { startAt: Date; endAt: Date }[] = [],
  timeBlocks: { startAt: Date; endAt: Date }[] = [],
) => ({
  weeklyHours: shift,
  shoots,
  timeBlocks,
});

describe('availability calculation', () => {
  it('uses studio hours and package duration, and closes invalid hours', () => {
    expect(parseStudioHours('09:00-18:00')).toEqual({ start: 540, end: 1080 });
    expect(parseStudioHours('18:00-09:00')).toBeNull();
    expect(parseStudioHours('Đóng cửa')).toBeNull();
    const slots = calculateAvailableSlots({
      dayStartUtc,
      durationMinutes: 120,
      studioHours: { start: 540, end: 720 },
      bufferMinutes: 0,
      photographers: [resource()],
      now: new Date('2026-11-20T00:00:00.000Z'),
    });
    expect(slots.map((slot) => slot.startAt)).toEqual([
      '2026-11-24T02:00:00.000Z',
      '2026-11-24T02:30:00.000Z',
      '2026-11-24T03:00:00.000Z',
    ]);
  });

  it('excludes busy staff but keeps a slot when another is free', () => {
    const busy = {
      startAt: new Date('2026-11-24T03:00:00Z'),
      endAt: new Date('2026-11-24T04:00:00Z'),
    };
    const slots = calculateAvailableSlots({
      dayStartUtc,
      durationMinutes: 60,
      studioHours: { start: 540, end: 780 },
      bufferMinutes: 30,
      photographers: [resource([busy]), resource([], [busy])],
      now: new Date('2026-11-20T00:00:00.000Z'),
    });
    expect(
      slots.find((slot) => slot.startAt === '2026-11-24T02:00:00.000Z')
        ?.availablePhotographers,
    ).toBe(1);
    expect(
      slots.some((slot) => slot.startAt === '2026-11-24T02:30:00.000Z'),
    ).toBe(false);
    expect(
      slots.find((slot) => slot.startAt === '2026-11-24T04:00:00.000Z')
        ?.availablePhotographers,
    ).toBe(1);
    expect(
      slots.find((slot) => slot.startAt === '2026-11-24T04:30:00.000Z')
        ?.availablePhotographers,
    ).toBe(2);
  });

  it('excludes active resource holds from available slots', () => {
    const hold = {
      startAt: new Date('2026-11-24T02:00:00Z'),
      endAt: new Date('2026-11-24T03:00:00Z'),
    };
    const slots = calculateAvailableSlots({
      dayStartUtc,
      durationMinutes: 60,
      studioHours: { start: 540, end: 720 },
      bufferMinutes: 0,
      photographers: [{ ...resource(), holds: [hold] }],
      now: new Date('2026-11-20T00:00:00Z'),
    });
    expect(
      slots.some((slot) => slot.startAt === hold.startAt.toISOString()),
    ).toBe(false);
    expect(
      slots.some((slot) => slot.startAt === hold.endAt.toISOString()),
    ).toBe(true);
  });
});
