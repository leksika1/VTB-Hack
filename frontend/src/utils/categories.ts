import {
  ShopCart,
  Home,
  Car,
  Study,
  Archive,
  Tag,
  type AppIcon,
} from '../components/ui/icons';
import type { BuiltinExpenseCategory, ExpenseCategory, FamilyCategory } from '../types';

export interface CategoryConfig {
  key: ExpenseCategory;
  label: string;
  icon: AppIcon;
  /** CSS variable for the category hue (chart marks, swatches) */
  color: string;
  /** Deeper step of the same hue, readable as an icon on the soft background */
  inkColor: string;
  /** CSS variable for the soft background behind the icon */
  softColor: string;
}

const BUILTIN_CATEGORIES: Record<BuiltinExpenseCategory, CategoryConfig> = {
  food: {
    key: 'food',
    label: 'Продукты',
    icon: ShopCart,
    color: 'var(--cat-food)',
    inkColor: 'var(--cat-food-ink)',
    softColor: 'var(--cat-food-soft)',
  },
  housing: {
    key: 'housing',
    label: 'Жильё',
    icon: Home,
    color: 'var(--cat-housing)',
    inkColor: 'var(--cat-housing-ink)',
    softColor: 'var(--cat-housing-soft)',
  },
  transport: {
    key: 'transport',
    label: 'Транспорт',
    icon: Car,
    color: 'var(--cat-transport)',
    inkColor: 'var(--cat-transport-ink)',
    softColor: 'var(--cat-transport-soft)',
  },
  kids: {
    key: 'kids',
    label: 'Дети',
    icon: Study,
    color: 'var(--cat-kids)',
    inkColor: 'var(--cat-kids-ink)',
    softColor: 'var(--cat-kids-soft)',
  },
  other: {
    key: 'other',
    label: 'Другое',
    icon: Archive,
    color: 'var(--cat-other)',
    inkColor: 'var(--cat-other-ink)',
    softColor: 'var(--cat-other-soft)',
  },
};

const BUILTIN_KEYS: BuiltinExpenseCategory[] = ['food', 'housing', 'transport', 'kids', 'other'];
const customConfigs = new Map<ExpenseCategory, CategoryConfig>();
const customDefinitions = new Map<ExpenseCategory, FamilyCategory>();

const COLOR_VARIABLES: Record<string, string> = {
  '#2549b2': '--cat-food',
  '#4e73cd': '--cat-housing',
  '#197eae': '--cat-transport',
  '#6b54c5': '--cat-kids',
  '#6a7687': '--cat-other',
};

function customConfig(definition: FamilyCategory): CategoryConfig {
  const variable = COLOR_VARIABLES[definition.color.toLowerCase()] ?? '--cat-other';
  const color = `var(${variable})`;
  return {
    key: definition.key,
    label: definition.name,
    icon: Tag,
    color,
    inkColor: color,
    softColor: `color-mix(in srgb, ${color} 12%, var(--surface))`,
  };
}

function fallbackConfig(key: ExpenseCategory): CategoryConfig {
  return {
    key,
    label: 'Своя категория',
    icon: Tag,
    color: 'var(--cat-other)',
    inkColor: 'var(--cat-other-ink)',
    softColor: 'var(--cat-other-soft)',
  };
}

/**
 * Словарь оставлен индексируемым: существующие списки и детали автоматически
 * получают имя, цвет и общую иконку для ключа custom:<id>.
 */
export const CATEGORIES = new Proxy(BUILTIN_CATEGORIES as Record<ExpenseCategory, CategoryConfig>, {
  get(target, property: string | symbol) {
    if (typeof property !== 'string') return Reflect.get(target, property);
    const key = property as ExpenseCategory;
    return target[key] ?? customConfigs.get(key) ?? fallbackConfig(key);
  },
});

/** Массив намеренно сохраняет ссылку: потребители видят обновлённый семейный справочник. */
export const ALL_CATEGORIES: ExpenseCategory[] = [...BUILTIN_KEYS];

export function replaceFamilyCategories(definitions: FamilyCategory[]): void {
  customConfigs.clear();
  customDefinitions.clear();
  for (const definition of definitions) {
    if (definition.builtin || !definition.key.startsWith('custom:')) continue;
    customDefinitions.set(definition.key, definition);
    customConfigs.set(definition.key, customConfig(definition));
  }
  ALL_CATEGORIES.splice(0, ALL_CATEGORIES.length, ...BUILTIN_KEYS, ...customDefinitions.keys());
}

export function addFamilyCategory(definition: FamilyCategory): void {
  if (definition.builtin || !definition.key.startsWith('custom:')) return;
  customDefinitions.set(definition.key, definition);
  customConfigs.set(definition.key, customConfig(definition));
  if (!ALL_CATEGORIES.includes(definition.key)) ALL_CATEGORIES.push(definition.key);
}

export function removeFamilyCategory(key: ExpenseCategory): void {
  customDefinitions.delete(key);
  customConfigs.delete(key);
  const index = ALL_CATEGORIES.indexOf(key);
  if (index >= BUILTIN_KEYS.length) ALL_CATEGORIES.splice(index, 1);
}

export function familyCategories(): FamilyCategory[] {
  return [
    ...BUILTIN_KEYS.map((key) => ({
      key,
      name: BUILTIN_CATEGORIES[key].label,
      color: BUILTIN_CATEGORIES[key].color,
      builtin: true,
    })),
    ...customDefinitions.values(),
  ];
}

export function emptyCategoryRecord(): Record<ExpenseCategory, number> {
  return Object.fromEntries(ALL_CATEGORIES.map((key) => [key, 0])) as Record<ExpenseCategory, number>;
}
