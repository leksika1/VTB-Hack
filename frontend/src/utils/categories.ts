import { createElement, type SVGProps } from 'react';
import { Tag, type AppIcon } from '../components/ui/icons';
import type { BuiltinExpenseCategory, ExpenseCategory, FamilyCategory } from '../types';

type IconNode = [tag: 'path' | 'circle' | 'rect' | 'line' | 'polyline', attributes: Record<string, string | number>];

/** Small local Lucide-compatible glyphs keep category marks precise without another runtime dependency. */
function categoryGlyph(nodes: IconNode[]): AppIcon {
  return function CategoryGlyph({ size = 20, className = '', ...props }: SVGProps<SVGSVGElement> & { size?: number }) {
    return createElement(
      'svg',
      {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 2,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': props['aria-label'] ? undefined : true,
        ...props,
        className: `category-glyph ${className}`,
      },
      ...nodes.map(([tag, attributes], index) => createElement(tag, { key: index, ...attributes })),
    );
  };
}

const ShoppingBasket = categoryGlyph([
  ['path', { d: 'm15 11-1 9' }], ['path', { d: 'm9 11 1 9' }],
  ['path', { d: 'M5 11h14' }], ['path', { d: 'M17 8a5 5 0 0 0-10 0' }],
  ['path', { d: 'M2 11h20l-2 9H4z' }],
]);
const House = categoryGlyph([
  ['path', { d: 'm3 10 9-7 9 7' }], ['path', { d: 'M5 9v11h14V9' }],
  ['path', { d: 'M9 20v-6h6v6' }],
]);
const CarFront = categoryGlyph([
  ['path', { d: 'm5 17-1 2v2' }], ['path', { d: 'm19 17 1 2v2' }],
  ['path', { d: 'M5 17h14' }], ['path', { d: 'M6 9l2-5h8l2 5' }],
  ['path', { d: 'M4 9h16a2 2 0 0 1 2 2v6H2v-6a2 2 0 0 1 2-2Z' }],
  ['circle', { cx: 7, cy: 13, r: 1 }], ['circle', { cx: 17, cy: 13, r: 1 }],
]);
const Baby = categoryGlyph([
  ['circle', { cx: 12, cy: 6, r: 3 }], ['path', { d: 'M9 10h6v10H9z' }],
  ['path', { d: 'M9 12H5a2 2 0 0 0-2 2v2' }], ['path', { d: 'M15 12h4a2 2 0 0 1 2 2v2' }],
  ['path', { d: 'M9 17 7 21' }], ['path', { d: 'm15 17 2 4' }],
]);
const Shapes = categoryGlyph([
  ['circle', { cx: 7, cy: 7, r: 3 }], ['rect', { x: 14, y: 4, width: 6, height: 6, rx: 1 }],
  ['path', { d: 'm5 20 3.5-6 3.5 6z' }], ['path', { d: 'M15 14h5v6h-5z' }],
]);
const HeartPulse = categoryGlyph([
  ['path', { d: 'M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 12 5a5.5 5.5 0 0 0-10 3.5C2 14 12 21 12 21' }],
  ['path', { d: 'M3.2 14H8l2-4 3 8 2-4h5.8' }],
]);
const Wifi = categoryGlyph([
  ['path', { d: 'M5 12.55a11 11 0 0 1 14 0' }], ['path', { d: 'M8.5 16a6 6 0 0 1 7 0' }],
  ['path', { d: 'M2 9a16 16 0 0 1 20 0' }], ['circle', { cx: 12, cy: 20, r: 1 }],
]);
const Clapperboard = categoryGlyph([
  ['path', { d: 'M4 11h16v9H4z' }], ['path', { d: 'm4 11 2-6 15-2-1 5z' }],
  ['path', { d: 'm8 5 2 5' }], ['path', { d: 'm14 4 2 5' }],
]);
const Coffee = categoryGlyph([
  ['path', { d: 'M3 8h14v7a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5z' }],
  ['path', { d: 'M17 10h2a3 3 0 0 1 0 6h-2' }], ['path', { d: 'M6 2v2' }],
  ['path', { d: 'M10 2v2' }], ['path', { d: 'M14 2v2' }],
]);
const CreditCard = categoryGlyph([
  ['rect', { x: 2, y: 5, width: 20, height: 14, rx: 2 }],
  ['line', { x1: 2, y1: 10, x2: 22, y2: 10 }], ['line', { x1: 6, y1: 15, x2: 10, y2: 15 }],
]);

export interface CategoryConfig {
  key: ExpenseCategory;
  label: string;
  icon: AppIcon;
  /** CSS variable for the category hue (chart marks, swatches) */
  color: string;
  /** Icon colour on the category tile. */
  inkColor: string;
  /** Tile background; retained separately for consumers that need it. */
  softColor: string;
}

const BUILTIN_CATEGORIES: Record<BuiltinExpenseCategory, CategoryConfig> = {
  food: {
    key: 'food',
    label: 'Продукты',
    icon: ShoppingBasket,
    color: 'var(--cat-food)',
    inkColor: 'var(--category-icon-ink)',
    softColor: 'var(--cat-food)',
  },
  housing: {
    key: 'housing',
    label: 'Жильё',
    icon: House,
    color: 'var(--cat-housing)',
    inkColor: 'var(--category-icon-ink)',
    softColor: 'var(--cat-housing)',
  },
  transport: {
    key: 'transport',
    label: 'Транспорт',
    icon: CarFront,
    color: 'var(--cat-transport)',
    inkColor: 'var(--category-icon-ink)',
    softColor: 'var(--cat-transport)',
  },
  kids: {
    key: 'kids',
    label: 'Дети',
    icon: Baby,
    color: 'var(--cat-kids)',
    inkColor: 'var(--category-icon-ink)',
    softColor: 'var(--cat-kids)',
  },
  other: {
    key: 'other',
    label: 'Другое',
    icon: Shapes,
    color: 'var(--cat-other)',
    inkColor: 'var(--category-icon-ink)',
    softColor: 'var(--cat-other)',
  },
};

const BUILTIN_KEYS: BuiltinExpenseCategory[] = ['food', 'housing', 'transport', 'kids', 'other'];
const customConfigs = new Map<ExpenseCategory, CategoryConfig>();
const customDefinitions = new Map<ExpenseCategory, FamilyCategory>();

const CUSTOM_PALETTE = [
  '--cat-health', '--cat-communication', '--cat-entertainment', '--cat-cafe', '--cat-subscriptions',
  '--cat-food', '--cat-housing', '--cat-transport', '--cat-kids', '--cat-other',
] as const;

const CUSTOM_SEMANTICS: { pattern: RegExp; variable: string; icon: AppIcon }[] = [
  { pattern: /здоров|аптек|медицин|врач|лекар/i, variable: '--cat-health', icon: HeartPulse },
  { pattern: /связ|интернет|телефон|мобиль/i, variable: '--cat-communication', icon: Wifi },
  { pattern: /развлеч|кино|театр|игр|концерт/i, variable: '--cat-entertainment', icon: Clapperboard },
  { pattern: /кафе|кофе|ресторан|бар/i, variable: '--cat-cafe', icon: Coffee },
  { pattern: /подпис|стрим|онлайн.?сервис/i, variable: '--cat-subscriptions', icon: CreditCard },
];

function stablePaletteIndex(value: string): number {
  let hash = 0;
  for (const char of value) hash = ((hash << 5) - hash + char.codePointAt(0)!) | 0;
  return Math.abs(hash) % CUSTOM_PALETTE.length;
}

function customConfig(definition: FamilyCategory): CategoryConfig {
  const semantic = CUSTOM_SEMANTICS.find(({ pattern }) => pattern.test(definition.name));
  const variable = semantic?.variable ?? CUSTOM_PALETTE[stablePaletteIndex(`${definition.key}:${definition.name}`)];
  const color = `var(${variable})`;
  return {
    key: definition.key,
    label: definition.name,
    icon: semantic?.icon ?? Tag,
    color,
    inkColor: 'var(--category-icon-ink)',
    softColor: color,
  };
}

function fallbackConfig(key: ExpenseCategory): CategoryConfig {
  return {
    key,
    label: 'Своя категория',
    icon: Tag,
    color: 'var(--cat-other)',
    inkColor: 'var(--category-icon-ink)',
    softColor: 'var(--cat-other)',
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
