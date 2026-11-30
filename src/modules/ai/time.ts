/**
 * Date helpers for the assistant. Lumora runs on a fixed UTC+7 business clock
 * (see AvailabilityService), so these helpers use the same fixed offset.
 */
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
export const VIETNAM_OFFSET_MS = 7 * 60 * MINUTE;

export const WEEKDAY_KEYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
] as const;

export const WEEKDAY_LABELS = [
  'Chủ nhật',
  'Thứ Hai',
  'Thứ Ba',
  'Thứ Tư',
  'Thứ Năm',
  'Thứ Sáu',
  'Thứ Bảy',
] as const;

const pad = (value: number) => String(value).padStart(2, '0');

/** Wall-clock parts of an instant in Vietnam. */
export function vietnamParts(value: Date) {
  const local = new Date(value.getTime() + VIETNAM_OFFSET_MS);
  return {
    year: local.getUTCFullYear(),
    month: local.getUTCMonth() + 1,
    day: local.getUTCDate(),
    weekday: local.getUTCDay(),
    hour: local.getUTCHours(),
    minute: local.getUTCMinutes(),
  };
}

/** `YYYY-MM-DD` of an instant in Vietnam. */
export function vietnamDate(value: Date): string {
  const parts = vietnamParts(value);
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`;
}

/** Parses `YYYY-MM-DD` into a calendar date; returns null when invalid. */
export function parseYmd(value: string): { utcMidnight: Date } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.toISOString().slice(0, 10) !== value) return null;
  return { utcMidnight: date };
}

/** Adds whole days to a `YYYY-MM-DD` date. */
export function addDays(ymd: string, days: number): string {
  const parsed = parseYmd(ymd);
  if (!parsed) throw new Error(`Invalid date ${ymd}`);
  return new Date(parsed.utcMidnight.getTime() + days * DAY)
    .toISOString()
    .slice(0, 10);
}

/** Whole days from `from` to `to` (both `YYYY-MM-DD`). */
export function daysBetween(from: string, to: string): number {
  const a = parseYmd(from);
  const b = parseYmd(to);
  if (!a || !b) throw new Error('Invalid date');
  return Math.round((b.utcMidnight.getTime() - a.utcMidnight.getTime()) / DAY);
}

export function weekdayOf(ymd: string): number {
  const parsed = parseYmd(ymd);
  if (!parsed) throw new Error(`Invalid date ${ymd}`);
  return parsed.utcMidnight.getUTCDay();
}

/** "Thứ Bảy 05/12/2026" */
export function dateLabel(ymd: string): string {
  const [year, month, day] = ymd.split('-');
  return `${WEEKDAY_LABELS[weekdayOf(ymd)]} ${day}/${month}/${year}`;
}

/** "09:00" in Vietnam time. */
export function timeLabel(value: Date): string {
  const parts = vietnamParts(value);
  return `${pad(parts.hour)}:${pad(parts.minute)}`;
}

/** "09:00, Thứ Bảy 05/12/2026" */
export function dateTimeLabel(value: Date): string {
  return `${timeLabel(value)}, ${dateLabel(vietnamDate(value))}`;
}

/** ISO 8601 with the Vietnam offset, e.g. 2026-12-05T09:00:00+07:00. */
export function vietnamIso(value: Date): string {
  const parts = vietnamParts(value);
  return `${vietnamDate(value)}T${pad(parts.hour)}:${pad(parts.minute)}:00+07:00`;
}

export function minutesOfDay(value: Date): number {
  const parts = vietnamParts(value);
  return parts.hour * 60 + parts.minute;
}

export type OpeningHours = Partial<
  Record<(typeof WEEKDAY_KEYS)[number], unknown>
> | null;

function hoursOf(openingHours: OpeningHours, weekday: number): string | null {
  const value = openingHours?.[WEEKDAY_KEYS[weekday]];
  return typeof value === 'string' && /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(value)
    ? value
    : null;
}

/**
 * Calendar the model uses to resolve relative dates ("ngày mai", "cuối tuần",
 * "tuần sau"). Tools still validate every date they receive.
 */
export function buildDateContext(
  now: Date,
  openingHours: OpeningHours,
  days = 14,
): string {
  const today = vietnamDate(now);
  const todayWeekday = weekdayOf(today);
  const lines: string[] = [];
  const hoursText = (ymd: string) => {
    const hours = hoursOf(openingHours, weekdayOf(ymd));
    return hours ? hours.replace('-', '–') : 'studio nghỉ';
  };
  lines.push(
    `Hôm nay: ${dateLabel(today)} (${hoursText(today)}). Giờ hiện tại: ${timeLabel(now)} (Asia/Ho_Chi_Minh).`,
  );
  lines.push(
    `Ngày mai: ${dateLabel(addDays(today, 1))} (${hoursText(addDays(today, 1))}).`,
  );

  // Weekend: the nearest Saturday/Sunday not yet passed.
  const toSaturday = (6 - todayWeekday + 7) % 7;
  let saturday = addDays(today, toSaturday);
  let sunday = addDays(saturday, 1);
  let weekendNote = '';
  if (todayWeekday === 0) {
    // Sunday: "cuối tuần này" is ambiguous; prefer the coming weekend.
    saturday = addDays(today, 6);
    sunday = addDays(today, 7);
    weekendNote =
      ' Hôm nay đã là Chủ nhật nên "cuối tuần này" được hiểu là cuối tuần tới; hãy hỏi lại nếu khách ý nói hôm nay.';
  }
  lines.push(
    `Cuối tuần gần nhất: ${dateLabel(saturday)} và ${dateLabel(sunday)}.${weekendNote}`,
  );

  // Next calendar week (Monday–Sunday).
  const toNextMonday = (8 - todayWeekday) % 7 || 7;
  const nextMonday = addDays(today, toNextMonday);
  lines.push(
    `Tuần sau: ${dateLabel(nextMonday)} – ${dateLabel(addDays(nextMonday, 6))}.`,
  );
  lines.push('Lịch 14 ngày tới:');
  for (let index = 0; index < days; index += 1) {
    const ymd = addDays(today, index);
    lines.push(`- ${ymd}: ${dateLabel(ymd)} (${hoursText(ymd)})`);
  }
  lines.push(
    'Quy ước: "sáng" là trước 12:00, "chiều" 12:00–17:00, "tối" từ 17:00.',
  );
  return lines.join('\n');
}

export function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat('vi-VN').format(amount)} ₫`;
}
