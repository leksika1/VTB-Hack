import { ApiError } from '../api/errors';
import type { AutoTopupFrequency, AutoTopupInput, AutoTopupRule } from '../types';
import { demoToday, nextId, notify, splitExpense } from './logic';
import type { DemoExpense, DemoMethod, DemoState } from './types';

interface DemoAutoTopupRule {
  id: string;
  memberId: string;
  amountKop: number;
  frequency: AutoTopupFrequency;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  lastDay: boolean;
  enabled: boolean;
  nextRunOn: string;
  createdAt: number;
  updatedAt: number;
}

type ExtendedDemoState = DemoState & { autoTopups?: DemoAutoTopupRule[] };
type Body = Record<string, unknown>;

function rules(state: DemoState): DemoAutoTopupRule[] {
  const extended = state as ExtendedDemoState;
  extended.autoTopups ??= [];
  return extended.autoTopups;
}

function fail(message: string, field?: string, status = 422): never {
  throw new ApiError(message, field, status);
}

function amountKop(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) fail('Сумма должна быть больше нуля', 'amount');
  const kop = Math.round(value * 100);
  if (Math.abs(value * 100 - kop) > 1e-6) fail('Не больше двух знаков после запятой', 'amount');
  return kop;
}

function parseDate(value: string): Date {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function isoDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function lastDay(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function nextDemoAutoTopupDate(
  from: string,
  frequency: AutoTopupFrequency,
  dayOfWeek: number | null,
  dayOfMonth: number | null,
  useLastDay: boolean,
): string {
  const start = parseDate(from);
  if (frequency === 'weekly') {
    if (dayOfWeek === null || dayOfWeek < 1 || dayOfWeek > 7) fail('Выберите день недели', 'dayOfWeek');
    const current = start.getUTCDay() || 7;
    start.setUTCDate(start.getUTCDate() + (dayOfWeek - current + 7) % 7);
    return isoDate(start);
  }
  if (useLastDay && dayOfMonth !== null) fail('Для последнего дня число месяца не указывают', 'dayOfMonth');
  if (!useLastDay && (dayOfMonth === null || dayOfMonth < 1 || dayOfMonth > 28)) {
    fail('Выберите день месяца от 1 до 28 или последний день', 'dayOfMonth');
  }
  const candidate = new Date(Date.UTC(
    start.getUTCFullYear(), start.getUTCMonth(),
    useLastDay ? lastDay(start.getUTCFullYear(), start.getUTCMonth() + 1) : dayOfMonth!,
  ));
  if (candidate >= start) return isoDate(candidate);
  const year = start.getUTCFullYear() + Number(start.getUTCMonth() === 11);
  const month = (start.getUTCMonth() + 1) % 12;
  return isoDate(new Date(Date.UTC(year, month, useLastDay ? lastDay(year, month + 1) : dayOfMonth!)));
}

function normalizeSchedule(input: Body, existing?: DemoAutoTopupRule): Omit<AutoTopupInput, 'amount' | 'enabled'> {
  const frequency = (input.frequency ?? existing?.frequency) as AutoTopupFrequency;
  if (frequency !== 'weekly' && frequency !== 'monthly') fail('Выберите расписание', 'frequency');
  const dayOfWeek = Object.hasOwn(input, 'dayOfWeek') ? input.dayOfWeek : existing?.dayOfWeek ?? null;
  const dayOfMonth = Object.hasOwn(input, 'dayOfMonth') ? input.dayOfMonth : existing?.dayOfMonth ?? null;
  const useLastDay = Object.hasOwn(input, 'lastDay') ? input.lastDay : existing?.lastDay ?? false;
  if (dayOfWeek !== null && (!Number.isInteger(dayOfWeek) || (dayOfWeek as number) < 1 || (dayOfWeek as number) > 7)) {
    fail('Выберите день недели', 'dayOfWeek');
  }
  if (dayOfMonth !== null && (!Number.isInteger(dayOfMonth) || (dayOfMonth as number) < 1 || (dayOfMonth as number) > 28)) {
    fail('Выберите день месяца от 1 до 28', 'dayOfMonth');
  }
  if (typeof useLastDay !== 'boolean') fail('Проверьте расписание', 'lastDay');
  if (frequency === 'weekly' && (dayOfWeek === null || dayOfMonth !== null || useLastDay)) {
    fail('Для еженедельного правила нужен только день недели', 'frequency');
  }
  if (frequency === 'monthly' && (dayOfWeek !== null || (dayOfMonth === null) === !useLastDay)) {
    fail('Для ежемесячного правила выберите день месяца или последний день', 'frequency');
  }
  return { frequency, dayOfWeek: dayOfWeek as number | null, dayOfMonth: dayOfMonth as number | null, lastDay: useLastDay };
}

function output(state: DemoState, rule: DemoAutoTopupRule): AutoTopupRule {
  return {
    id: rule.id,
    memberId: rule.memberId,
    memberName: state.members.find((member) => member.id === rule.memberId)?.name ?? 'Бывший участник',
    amount: rule.amountKop / 100,
    frequency: rule.frequency,
    dayOfWeek: rule.dayOfWeek,
    dayOfMonth: rule.dayOfMonth,
    lastDay: rule.lastDay,
    enabled: rule.enabled,
    nextRunOn: rule.nextRunOn,
    createdAt: rule.createdAt,
    updatedAt: rule.updatedAt,
  };
}

export function isDemoAutoTopupPath(path: string): boolean {
  return path === '/account/auto-topups' || /^\/account\/auto-topups\/[^/]+$/.test(path);
}

export function handleDemoAutoTopup(
  state: DemoState, method: DemoMethod, path: string, body: Body,
): AutoTopupRule[] | AutoTopupRule | undefined {
  const collection = rules(state);
  if (path === '/account/auto-topups' && method === 'GET') {
    const active = new Set(state.members.map((member) => member.id));
    return collection.filter((rule) => active.has(rule.memberId)).map((rule) => output(state, rule));
  }
  if (path === '/account/auto-topups' && method === 'POST') {
    if (collection.filter((rule) => rule.memberId === state.currentUserId).length >= 3) {
      fail('Можно настроить не больше трёх автопополнений', undefined, 409);
    }
    const schedule = normalizeSchedule(body);
    const now = Date.now();
    const rule: DemoAutoTopupRule = {
      id: nextId(state, 'auto-topup'), memberId: state.currentUserId, amountKop: amountKop(body.amount),
      ...schedule, enabled: body.enabled === undefined ? true : body.enabled === true,
      nextRunOn: nextDemoAutoTopupDate(demoToday(), schedule.frequency, schedule.dayOfWeek, schedule.dayOfMonth, schedule.lastDay),
      createdAt: now, updatedAt: now,
    };
    collection.push(rule);
    return output(state, rule);
  }
  const id = decodeURIComponent(path.split('/')[3] ?? '');
  const rule = collection.find((item) => item.id === id);
  if (!rule) fail('Правило автопополнения не найдено', undefined, 404);
  if (rule.memberId !== state.currentUserId) fail('Изменять автопополнение может только его автор', undefined, 403);
  if (method === 'DELETE') {
    (state as ExtendedDemoState).autoTopups = collection.filter((item) => item.id !== id);
    return undefined;
  }
  if (method !== 'PATCH') fail('Недоступно в демо', undefined, 400);
  if (body.amount !== undefined) rule.amountKop = amountKop(body.amount);
  const scheduleFields = ['frequency', 'dayOfWeek', 'dayOfMonth', 'lastDay'];
  if (scheduleFields.some((field) => Object.hasOwn(body, field))) {
    const schedule = normalizeSchedule(body, rule);
    Object.assign(rule, schedule);
    rule.nextRunOn = nextDemoAutoTopupDate(demoToday(), schedule.frequency, schedule.dayOfWeek, schedule.dayOfMonth, schedule.lastDay);
  }
  if (body.enabled !== undefined) {
    if (typeof body.enabled !== 'boolean') fail('Проверьте переключатель', 'enabled');
    if (body.enabled && !rule.enabled) {
      rule.nextRunOn = nextDemoAutoTopupDate(demoToday(), rule.frequency, rule.dayOfWeek, rule.dayOfMonth, rule.lastDay);
    }
    rule.enabled = body.enabled;
  }
  rule.updatedAt = Date.now();
  return output(state, rule);
}

function money(kop: number): string {
  return kop % 100 === 0
    ? `${Math.trunc(kop / 100).toLocaleString('ru-RU')} ₽`
    : `${(kop / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₽`;
}

export function runDueDemoAutoTopups(state: DemoState): void {
  const today = demoToday();
  const active = new Set(state.members.map((member) => member.id));
  for (const rule of rules(state)) {
    if (!active.has(rule.memberId)) rule.enabled = false;
    if (!rule.enabled || rule.nextRunOn > today) continue;
    const contributionId = nextId(state, 'account');
    state.accountContributions.push({
      id: contributionId, memberId: rule.memberId, amountKop: rule.amountKop,
      date: rule.nextRunOn, createdAt: Date.now(), source: 'auto_topup', autoTopupRuleId: rule.id,
    });
    const text = `Общий счёт пополнен на ${money(rule.amountKop)} автоматически`;
    notify(state, [rule.memberId], 'auto_topup', 'Автопополнение выполнено', text,
      { ruleId: rule.id, contributionId, amount: rule.amountKop / 100 }, `auto_topup:${rule.id}:${rule.nextRunOn}`);
    const after = parseDate(rule.nextRunOn);
    after.setUTCDate(after.getUTCDate() + 1);
    rule.nextRunOn = nextDemoAutoTopupDate(isoDate(after), rule.frequency, rule.dayOfWeek, rule.dayOfMonth, rule.lastDay);
    rule.updatedAt = Date.now();
  }
}

export function demoSplitNotificationsEnabled(state: DemoState): boolean {
  return (state.preferences[state.currentUserId] as { splitNotifications?: boolean } | undefined)?.splitNotifications ?? true;
}

export function setDemoSplitNotifications(state: DemoState, enabled: boolean): void {
  const preferences = state.preferences[state.currentUserId];
  if (preferences) (preferences as typeof preferences & { splitNotifications?: boolean }).splitNotifications = enabled;
}

export function notifyDemoSplitExpense(state: DemoState, expense: DemoExpense, changed = false): void {
  if (expense.splitMode !== 'equal' && expense.splitMode !== 'shares') return;
  const shares = splitExpense(expense);
  const recipients = Object.keys(shares).filter((id) => id !== state.currentUserId && shares[id] > 0
    && ((state.preferences[id] as { splitNotifications?: boolean } | undefined)?.splitNotifications ?? true));
  if (recipients.length === 0) return;
  const actor = state.members.find((member) => member.id === state.currentUserId)?.name ?? 'Участник';
  const feminine = actor.trim().toLocaleLowerCase('ru-RU').endsWith('а') || actor.trim().toLocaleLowerCase('ru-RU').endsWith('я');
  const verb = changed ? feminine ? 'изменила' : 'изменил' : feminine ? 'добавила' : 'добавил';
  const signature = `${expense.amountKop}:${Object.entries(shares).sort(([a], [b]) => a.localeCompare(b)).map(([id, share]) => `${id}:${share}`).join('|')}`;
  for (const memberId of recipients) {
    const text = `${actor} ${verb} «${expense.title}» ${money(expense.amountKop)} — ваша доля ${money(shares[memberId])}`;
    notify(state, [memberId], 'split_expense', 'Новая трата на поделить', text,
      { expenseId: expense.id, amount: expense.amountKop / 100, share: shares[memberId] / 100 },
      `split_expense:${expense.id}:${signature}`);
  }
}
