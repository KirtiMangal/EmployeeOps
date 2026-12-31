export interface HolidayItem {
  date: string;
  name: string;
  isOptional: boolean;
}

export interface DayCountInput {
  startDate: string;
  endDate: string;
  startHalf: 'full' | 'first' | 'second';
  endHalf: 'full' | 'first' | 'second';
  hours?: number;
  weekendDays: number[];
  holidays: HolidayItem[];
  countsWeekends: boolean;
  countsHolidays: boolean;
}

export interface ExcludedDay {
  date: string;
  reason: 'weekend' | 'holiday';
  name: string;
}

export interface DayCountResult {
  daysCount: number;
  excluded: ExcludedDay[];
  workingDates: string[];
}

function parseDateUtc(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!));
}

function formatDateUtc(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Pure, deterministic leave day-count calculator (PRD §4 Rule 1, LV-5).
 */
export function calculateLeaveDays(input: DayCountInput): DayCountResult {
  const start = parseDateUtc(input.startDate);
  const end = parseDateUtc(input.endDate);
  if (end.getTime() < start.getTime()) {
    throw new Error('end_date must be on or after start_date');
  }

  const weekendSet = new Set(input.weekendDays);
  const holidayByDate = new Map(
    input.holidays.filter((h) => !h.isOptional).map((h) => [h.date, h.name]),
  );

  const excluded: ExcludedDay[] = [];
  const workingDates: string[] = [];

  for (let cur = new Date(start); cur.getTime() <= end.getTime(); cur.setUTCDate(cur.getUTCDate() + 1)) {
    const iso = formatDateUtc(cur);
    const dayOfWeek = cur.getUTCDay();

    if (!input.countsWeekends && weekendSet.has(dayOfWeek)) {
      excluded.push({ date: iso, reason: 'weekend', name: 'Weekend' });
      continue;
    }

    const holidayName = holidayByDate.get(iso);
    if (!input.countsHolidays && holidayName) {
      excluded.push({ date: iso, reason: 'holiday', name: holidayName });
      continue;
    }

    workingDates.push(iso);
  }

  if (workingDates.length === 0) {
    return { daysCount: 0, excluded, workingDates };
  }

  if (input.hours !== undefined) {
    const hourlyDays = Math.round((input.hours / 8) * 100) / 100;
    return { daysCount: hourlyDays, excluded, workingDates };
  }

  let total = workingDates.length;
  if (input.startDate === input.endDate) {
    if (input.startHalf !== 'full' || input.endHalf !== 'full') {
      total = 0.5;
    }
  } else {
    if (workingDates.includes(input.startDate) && input.startHalf !== 'full') {
      total -= 0.5;
    }
    if (workingDates.includes(input.endDate) && input.endHalf !== 'full') {
      total -= 0.5;
    }
  }

  return {
    daysCount: Math.max(0, Math.round(total * 100) / 100),
    excluded,
    workingDates,
  };
}
