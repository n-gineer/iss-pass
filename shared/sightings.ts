export interface Sighting {
  date: string;
  visible: string;
  maxHeight: string;
  appears: string;
  disappears: string;
  startMs: number;
  eligibleUntilMs: number;
}

export interface SightingTelemetry {
  visibleMinutes: number;
  maxElevationDeg: number;
  appearDeg: number;
  appearDir: string;
  disappearDeg: number;
  disappearDir: string;
}

const WEEKDAYS: Record<string, number> = {
  sun: 0,
  mon: 1,
  tue: 2,
  wed: 3,
  thu: 4,
  fri: 5,
  sat: 6,
};

const MONTHS: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR;
const GRACE_MS = 60_000;

const DATE_PATTERN = /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat)\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{1,2}),\s+(\d{1,2}):(\d{2})\s+(AM|PM)$/i;
const VISIBLE_PATTERN = /^(\d+)\s+min(?:s|utes?)?$/i;

interface ParsedDateParts {
  weekday: number;
  month: number;
  day: number;
  hour24: number;
  minute: number;
}

function decodeHtmlText(value: string): string {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&deg;|&#176;|&#x0*b0;/gi, "°")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#39;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, " ")
    .replace(/[^\x20-\x7E\u00B0]/g, "")
    .trim();
}

function parseDateParts(raw: string): ParsedDateParts | null {
  const match = DATE_PATTERN.exec(raw.trim());
  if (!match) return null;

  const weekday = WEEKDAYS[match[1].toLowerCase()];
  const month = MONTHS[match[2].toLowerCase()];
  const day = Number(match[3]);
  const hour12 = Number(match[4]);
  const minute = Number(match[5]);
  const meridiem = match[6].toUpperCase();

  if (
    weekday === undefined ||
    month === undefined ||
    !Number.isInteger(day) ||
    day < 1 ||
    day > 31 ||
    !Number.isInteger(hour12) ||
    hour12 < 1 ||
    hour12 > 12 ||
    !Number.isInteger(minute) ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }

  let hour24: number;
  if (meridiem === "AM") {
    hour24 = hour12 === 12 ? 0 : hour12;
  } else {
    hour24 = hour12 === 12 ? 12 : hour12 + 12;
  }

  return { weekday, month, day, hour24, minute };
}

function parseVisibleMinutes(raw: string): number | null {
  const match = VISIBLE_PATTERN.exec(raw.trim());
  if (!match) return null;

  const minutes = Number(match[1]);
  if (!Number.isSafeInteger(minutes) || minutes < 0) {
    return null;
  }

  return minutes;
}

function buildValidatedLocalDate(year: number, parts: ParsedDateParts): Date | null {
  const date = new Date(year, parts.month, parts.day, parts.hour24, parts.minute, 0, 0);
  if (
    Number.isNaN(date.getTime()) ||
    date.getFullYear() !== year ||
    date.getMonth() !== parts.month ||
    date.getDate() !== parts.day ||
    date.getHours() !== parts.hour24 ||
    date.getMinutes() !== parts.minute ||
    date.getDay() !== parts.weekday
  ) {
    return null;
  }

  return date;
}

function inferFirstRowDate(parts: ParsedDateParts, nowDate: Date): { year: number; date: Date } | null {
  const currentYear = nowDate.getFullYear();
  const nowCalendarDay = Date.UTC(currentYear, nowDate.getMonth(), nowDate.getDate());

  let best: { year: number; date: Date; distance: number } | null = null;

  for (const candidateYear of [currentYear - 1, currentYear, currentYear + 1]) {
    const candidateDate = buildValidatedLocalDate(candidateYear, parts);
    if (!candidateDate) continue;

    const candidateCalendarDay = Date.UTC(candidateYear, parts.month, parts.day);
    const distance = Math.abs(candidateCalendarDay - nowCalendarDay);
    if (!best || distance < best.distance) {
      best = { year: candidateYear, date: candidateDate, distance };
    }
  }

  return best ? { year: best.year, date: best.date } : null;
}

/**
 * Scans the first HTML sighting table in source order and returns the first valid
 * sighting whose end time plus a one-minute grace period is still in the future.
 */
export function selectNextSighting(html: string, now: number | Date = Date.now()): Sighting | null {
  const nowDate = now instanceof Date ? now : new Date(now);
  const nowMs = nowDate.getTime();
  if (Number.isNaN(nowMs)) return null;

  const tableStart = html.search(/<table/i);
  if (tableStart < 0) return null;

  const table = html.slice(tableStart);
  const rowPattern = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch: RegExpExecArray | null;

  let inferredYear: number | null = null;
  let prevMonth: number | null = null;

  while ((rowMatch = rowPattern.exec(table)) !== null) {
    if (/<th\b/i.test(rowMatch[1])) continue;

    const cells: string[] = [];
    const cellPattern = /<td\b[^>]*>([\s\S]*?)<\/td>/gi;
    let cellMatch: RegExpExecArray | null;

    while ((cellMatch = cellPattern.exec(rowMatch[1])) !== null) {
      const cell = decodeHtmlText(cellMatch[1]);
      if (cell.length > 0) cells.push(cell);
    }

    if (cells.length !== 5) continue;

    const dateParts = parseDateParts(cells[0]);
    const visibleMinutes = parseVisibleMinutes(cells[1]);
    if (!dateParts || visibleMinutes === null) continue;

    let startDate: Date | null = null;
    if (inferredYear === null) {
      const inferred = inferFirstRowDate(dateParts, nowDate);
      if (!inferred) continue;
      inferredYear = inferred.year;
      startDate = inferred.date;
    } else {
      const candidateYear: number =
        prevMonth === 11 && dateParts.month === 0 ? inferredYear + 1 : inferredYear;
      startDate = buildValidatedLocalDate(candidateYear, dateParts);
      if (!startDate) continue;
      inferredYear = candidateYear;
    }

    prevMonth = dateParts.month;

    const startMs = startDate.getTime();
    const eligibleUntilMs = startMs + visibleMinutes * MS_PER_MINUTE + GRACE_MS;
    if (nowMs < eligibleUntilMs) {
      return {
        date: cells[0],
        visible: cells[1],
        maxHeight: cells[2],
        appears: cells[3],
        disappears: cells[4],
        startMs,
        eligibleUntilMs,
      };
    }
  }

  return null;
}

/**
 * Formats the time remaining until a pass starts as compact days/hours/minutes,
 * omitting days when < 1 day and hours when < 1 hour, or "Now" once started.
 */
export function formatCountdown(startMs: number, nowMs: number = Date.now()): string {
  const remainingMs = startMs - nowMs;
  if (remainingMs <= 0) return "Now";

  const totalMinutes = Math.ceil(remainingMs / MS_PER_MINUTE);
  const days = Math.floor(totalMinutes / MINUTES_PER_DAY);
  const hours = Math.floor((totalMinutes % MINUTES_PER_DAY) / MINUTES_PER_HOUR);
  const minutes = totalMinutes % MINUTES_PER_HOUR;

  if (days > 0) {
    return `${days}d ${hours}h ${minutes}m`;
  }
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  return `${minutes}m`;
}

function stripAbove(value: string): string {
  return value.replace(/\babove\b/gi, "").replace(/\s+/g, " ").trim();
}

/**
 * Formats sighting details for the bottom row without the start countdown
 * and with the word "above" removed from each field.
 */
export function formatSightingDetails(sighting: Sighting): string {
  return [
    sighting.visible,
    sighting.maxHeight,
    sighting.appears,
    sighting.disappears,
  ]
    .map(stripAbove)
    .join(" | ");
}

const DEGREES_PATTERN = /^(\d+)\s*°?$/;
const ENDPOINT_PATTERN = /^(\d+)\s*°?\s*(?:above\s+)?([A-Z]{1,3})$/i;

function parseDegrees(raw: string, fallback: number): number {
  const match = DEGREES_PATTERN.exec(raw.trim());
  if (!match) return fallback;
  const deg = Number(match[1]);
  return Number.isSafeInteger(deg) ? deg : fallback;
}

function parseEndpoint(raw: string): { deg: number; dir: string } {
  const match = ENDPOINT_PATTERN.exec(raw.trim());
  if (!match) return { deg: 10, dir: "" };
  const deg = Number(match[1]);
  return {
    deg: Number.isSafeInteger(deg) ? deg : 10,
    dir: match[2].toUpperCase(),
  };
}

export function parseSightingTelemetry(sighting: Sighting): SightingTelemetry {
  const visibleMinutes = parseVisibleMinutes(sighting.visible) ?? 0;
  const maxElevationDeg = parseDegrees(sighting.maxHeight, 10);
  const appear = parseEndpoint(sighting.appears);
  const disappear = parseEndpoint(sighting.disappears);

  return {
    visibleMinutes,
    maxElevationDeg,
    appearDeg: appear.deg,
    appearDir: appear.dir,
    disappearDeg: disappear.deg,
    disappearDir: disappear.dir,
  };
}