export const MOSCOW_TIME_ZONE = 'Europe/Moscow';
const DAY_MS = 86_400_000;

const MONTHS = [
  'январь', 'февраль', 'март', 'апрель', 'май', 'июнь',
  'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь',
];
const MONTHS_PREPOSITIONAL = [
  'январе', 'феврале', 'марте', 'апреле', 'мае', 'июне',
  'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре',
];
const MONTHS_GENITIVE = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
];

const moscowPartsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: MOSCOW_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function moscowParts(date: Date): { year: number; month: number; day: number } {
  const parts = Object.fromEntries(
    moscowPartsFormatter.formatToParts(date).filter((part) => part.type !== 'literal').map((part) => [part.type, part.value])
  );
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day) };
}

function isoParts(iso: string): [number, number, number] {
  return [Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), Number(iso.slice(8, 10))];
}

function isoDayNumber(iso: string): number {
  const [year, month, day] = isoParts(iso);
  return Date.UTC(year, month - 1, day) / DAY_MS;
}

function shiftDate(iso: string, days: number): string {
  const [year, month, day] = isoParts(iso);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
}

export function formatMonthName(month: number): string {
  return capitalize(MONTHS[month - 1]);
}

/** Returns YYYY-MM in the business time zone, Europe/Moscow. */
export function toMonthKey(date: Date = new Date()): string {
  const { year, month } = moscowParts(date);
  return `${year}-${pad(month)}`;
}

export function toISODate(date: Date): string {
  const { year, month, day } = moscowParts(date);
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Noon UTC keeps a date-only value stable in every supported browser time zone. */
export function parseISODate(iso: string): Date {
  const [year, month, day] = isoParts(iso);
  return new Date(Date.UTC(year, month - 1, day, 12));
}

export function formatMonthKey(key: string): string {
  return capitalize(formatMonthLower(key));
}

export function formatMonthLower(key: string): string {
  const [year, month] = key.split('-');
  return `${MONTHS[Number(month) - 1]} ${year}`;
}

export function formatMonthIn(key: string): string {
  const [year, month] = key.split('-');
  const sameYear = Number(year) === moscowParts(new Date()).year;
  return `в ${MONTHS_PREPOSITIONAL[Number(month) - 1]}${sameYear ? '' : ` ${year}`}`;
}

export function formatMonthGenitive(key: string): string {
  const [year, month] = key.split('-');
  const sameYear = Number(year) === moscowParts(new Date()).year;
  return `${MONTHS_GENITIVE[Number(month) - 1]}${sameYear ? '' : ` ${year}`}`;
}

export function formatDateShort(iso: string): string {
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone: MOSCOW_TIME_ZONE,
    day: 'numeric',
    month: 'long',
  }).format(parseISODate(iso));
}

export function formatDayHeading(iso: string): string {
  const today = todayISO();
  if (iso === today) return 'Сегодня';
  if (iso === shiftDate(today, -1)) return 'Вчера';
  const weekday = new Intl.DateTimeFormat('ru-RU', {
    timeZone: MOSCOW_TIME_ZONE,
    weekday: 'long',
  }).format(parseISODate(iso));
  return `${formatDateShort(iso)}, ${weekday}`;
}

export function todayISO(): string {
  return toISODate(new Date());
}

export function shiftMonth(monthKey: string, delta: number): string {
  const [year, month] = monthKey.split('-').map(Number);
  const absoluteMonth = year * 12 + month - 1 + delta;
  const nextYear = Math.floor(absoluteMonth / 12);
  const nextMonth = ((absoluteMonth % 12) + 12) % 12 + 1;
  return `${nextYear}-${pad(nextMonth)}`;
}

export function daysInMonth(monthKey: string): number {
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function firstWeekdayOffsetMonday(monthKey: string): number {
  const [year, month] = monthKey.split('-').map(Number);
  return (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
}

export function moveDateToMonth(iso: string, monthKey: string): string {
  const day = Number(iso.slice(8, 10));
  return `${monthKey}-${pad(Math.min(day, daysInMonth(monthKey)))}`;
}

export function daysFromToday(iso: string): number {
  return isoDayNumber(iso) - isoDayNumber(todayISO());
}

export function formatMoscowTimestampDate(timestamp: number, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('ru-RU', { ...options, timeZone: MOSCOW_TIME_ZONE }).format(new Date(timestamp));
}

export function moscowYear(date: Date = new Date()): number {
  return moscowParts(date).year;
}

export function formatDueIn(iso: string): string {
  const days = daysFromToday(iso);
  if (days === 0) return 'Сегодня';
  if (days === 1) return 'Завтра';
  if (days > 1) return `Через ${days} ${plural(days, 'день', 'дня', 'дней')}`;
  const overdue = Math.abs(days);
  return `Просрочен на ${overdue} ${plural(overdue, 'день', 'дня', 'дней')}`;
}

export function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}
