import { ApiError } from '../api/errors';
import type { ExpenseCategory, FamilyCategory } from '../types';
import { nextId } from './logic';
import type { DemoMethod, DemoState } from './types';

interface DemoFamilyCategory extends FamilyCategory {
  builtin: false;
  createdBy: string;
  createdAt: number;
}

type StateWithCategories = DemoState & { familyCategories?: DemoFamilyCategory[] };

const BUILTIN: FamilyCategory[] = [
  { key: 'food', name: 'Продукты', color: '#2549b2', builtin: true },
  { key: 'housing', name: 'Жильё', color: '#4e73cd', builtin: true },
  { key: 'transport', name: 'Транспорт', color: '#197eae', builtin: true },
  { key: 'kids', name: 'Дети', color: '#6b54c5', builtin: true },
  { key: 'other', name: 'Другое', color: '#6a7687', builtin: true },
];
const PALETTE = BUILTIN.map((item) => item.color);
const MAX_CATEGORIES = 30;

function custom(state: DemoState): DemoFamilyCategory[] {
  const extended = state as StateWithCategories;
  extended.familyCategories ??= [];
  return extended.familyCategories;
}

function cleanName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  if (!name) throw new ApiError('Укажите название категории', 'name', 422, 'validation_error');
  if (name.length > 30) throw new ApiError('Не длиннее 30 символов', 'name', 422, 'validation_error');
  if ([...name].some((char) => /\p{C}/u.test(char))) {
    throw new ApiError('Уберите управляющие и невидимые символы', 'name', 422, 'validation_error');
  }
  return name;
}

function duplicate(state: DemoState, name: string, except?: ExpenseCategory): boolean {
  const normalized = name.toLocaleLowerCase('ru-RU');
  return BUILTIN.some((item) => item.name.toLocaleLowerCase('ru-RU') === normalized)
    || custom(state).some((item) => item.key !== except && item.name.toLocaleLowerCase('ru-RU') === normalized);
}

function bodyRecord(body: unknown): Record<string, unknown> {
  return body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : {};
}

export function demoCategoryKeys(state: DemoState): ExpenseCategory[] {
  return [...BUILTIN.map((item) => item.key), ...custom(state).map((item) => item.key)];
}

export function isDemoCategory(state: DemoState, value: unknown): value is ExpenseCategory {
  return typeof value === 'string' && demoCategoryKeys(state).includes(value as ExpenseCategory);
}

export function handleCategoryRequest(
  state: DemoState,
  method: DemoMethod,
  path: string,
  rawBody: unknown,
): { handled: boolean; result?: unknown } {
  if (path !== '/categories' && !/^\/categories\/[^/]+$/.test(path)) return { handled: false };
  const body = bodyRecord(rawBody);

  if (method === 'GET' && path === '/categories') {
    return { handled: true, result: [...BUILTIN, ...custom(state)] };
  }
  if (method === 'POST' && path === '/categories') {
    const name = cleanName(body.name);
    if (custom(state).length >= MAX_CATEGORIES) {
      throw new ApiError(`В семье можно создать не больше ${MAX_CATEGORIES} своих категорий`, undefined, 409, 'conflict');
    }
    if (duplicate(state, name)) throw new ApiError('Категория с таким названием уже есть', undefined, 409, 'conflict');
    const id = nextId(state, 'category');
    const item: DemoFamilyCategory = {
      key: `custom:${id}`,
      name,
      color: PALETTE[custom(state).length % PALETTE.length],
      builtin: false,
      createdBy: state.currentUserId,
      createdAt: Date.now(),
    };
    custom(state).push(item);
    return { handled: true, result: item };
  }

  const id = decodeURIComponent(path.slice('/categories/'.length));
  const key = `custom:${id}` as ExpenseCategory;
  const item = custom(state).find((category) => category.key === key);
  if (!item) throw new ApiError('Категория не найдена', undefined, 404, 'not_found');

  if (method === 'PATCH') {
    const name = cleanName(body.name);
    if (duplicate(state, name, key)) throw new ApiError('Категория с таким названием уже есть', undefined, 409, 'conflict');
    item.name = name;
    return { handled: true, result: item };
  }
  if (method === 'DELETE') {
    (state as StateWithCategories).familyCategories = custom(state).filter((category) => category.key !== key);
    for (const expense of state.expenses) if (expense.category === key) expense.category = 'other';
    for (const payment of state.payments) if (payment.category === key) payment.category = 'other';
    for (const budget of state.budgets) {
      const removed = budget.categoryPlansKop[key] ?? 0;
      delete budget.categoryPlansKop[key];
      budget.categoryPlansKop.other = (budget.categoryPlansKop.other ?? 0) + removed;
    }
    for (const importBatch of state.imports) {
      for (const row of importBatch.rows) if (row.suggestedCategory === key) row.suggestedCategory = 'other';
    }
    for (const pattern of Object.keys(state.categoryRules)) {
      if (state.categoryRules[pattern] === key) state.categoryRules[pattern] = 'other';
    }
    return { handled: true, result: undefined };
  }
  return { handled: false };
}
