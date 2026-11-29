import { SegmentedControl, SegmentedControlItem, T } from '@admiral-ds/react-ui';
import { useEffect, useId, useMemo, useState } from 'react';
import { BarChart, ChartPie } from '../ui/icons';
import type { Expense, ExpenseCategory } from '../../types';
import { ALL_CATEGORIES, CATEGORIES } from '../../utils/categories';
import { formatCurrency, sumAmounts } from '../../utils/currency';
import { plural, todayISO } from '../../utils/date';
import { Card } from '../ui/Card';
import { CategoryIcon } from '../ui/Misc';

type View = 'bar' | 'pie';

interface Slice {
  key: ExpenseCategory;
  amount: number;
  count: number;
  share: number;
}

const VIEW_STORAGE_KEY = 'fb-operations-chart-view';

function readView(): View {
  try {
    return localStorage.getItem(VIEW_STORAGE_KEY) === 'pie' ? 'pie' : 'bar';
  } catch {
    return 'bar';
  }
}

function saveView(view: View) {
  try {
    localStorage.setItem(VIEW_STORAGE_KEY, view);
  } catch {
    /* storage may be unavailable — the choice just won't be remembered */
  }
}

/** 38 000 → «38 тыс.»; used only for axis ticks, values are always shown in full */
function formatCompact(amount: number): string {
  if (amount >= 1_000_000) return `${Math.round(amount / 100_000) / 10} млн`;
  if (amount >= 1000) return `${Math.round(amount / 1000)} тыс.`;
  return String(Math.round(amount));
}

/** Round the axis maximum up to 1, 2, 2.5 or 5 × 10ⁿ */
function niceMax(value: number): number {
  if (value <= 0) return 1;
  const exp = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((m) => m * exp >= value) ?? 10;
  return step * exp;
}

/** Spending of the shown operations by category: column chart or donut, switchable */
interface SpendingChartsProps {
  /** The month’s expenses, so every category stays visible while filtering the history. */
  expenses: Expense[];
  /** Categories selected as a filter for the list */
  selected: ExpenseCategory[];
  /** Click on a column, segment or legend row toggles that category in the list filter */
  onToggle: (key: ExpenseCategory) => void;
  className?: string;
}

/** Spending by category, column chart or donut. Clicking a category filters the operations list. */
export function SpendingCharts({ expenses, selected, onToggle, className = '' }: SpendingChartsProps) {
  const [view, setView] = useState<View>(readView);
  const [active, setActive] = useState<ExpenseCategory | null>(null);

  const { slices, total } = useMemo(() => {
    const sum = sumAmounts(expenses.map((expense) => expense.amount));
    const list: Slice[] = ALL_CATEGORIES.map((key) => {
      const items = expenses.filter((e) => e.category === key);
      const amount = sumAmounts(items.map((expense) => expense.amount));
      return { key, amount, count: items.length, share: sum > 0 ? amount / sum : 0 };
    }).filter((s) => s.amount > 0);
    return { slices: list, total: sum };
  }, [expenses]);

  if (total === 0) return null;

  const changeView = (next: View) => {
    setView(next);
    setActive(null);
    saveView(next);
  };

  return (
    <Card tone="default" className={`p-4 sm:p-5 ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h2 className="text-lg font-semibold text-ink leading-tight">Расходы по категориям</h2>
          <p className="text-sm text-ink-2 mt-0.5">
            <span className="tabular">{formatCurrency(total)}</span>, {expenses.length}{' '}
            {plural(expenses.length, 'операция', 'операции', 'операций')}
          </p>
        </div>
        <ViewSwitcher view={view} onChange={changeView} />
      </div>

      <div key={view} className="animate-fade-in">
        {view === 'bar' ? (
          <ColumnChart slices={slices} active={active} onActive={setActive} selected={selected} onToggle={onToggle} />
        ) : (
          <DonutChart slices={slices} total={total} active={active} onActive={setActive} selected={selected} onToggle={onToggle} />
        )}
      </div>
    </Card>
  );
}

const VIEWS: { value: View; label: string; icon: React.ReactNode }[] = [
  { value: 'bar', label: 'Столбцы', icon: <BarChart size={20} className="block" /> },
  { value: 'pie', label: 'Круг', icon: <ChartPie size={20} className="block" /> },
];

function ViewSwitcher({ view, onChange }: { view: View; onChange: (view: View) => void }) {
  const name = useId();
  return (
    <SegmentedControl dimension="s" appearance="filled" aria-label="Вид графика">
      {VIEWS.map((option) => (
        <SegmentedControlItem
          key={option.value}
          name={name}
          value={option.value}
          iconStart={option.icon}
          checked={view === option.value}
          onChange={() => onChange(option.value)}
        >
          {option.label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}

interface ChartProps {
  slices: Slice[];
  active: ExpenseCategory | null;
  onActive: (key: ExpenseCategory | null) => void;
  selected: ExpenseCategory[];
  onToggle: (key: ExpenseCategory) => void;
}

/** Hover wins over the selection; otherwise categories outside the selection are dimmed */
function isDimmed(key: ExpenseCategory, active: ExpenseCategory | null, selected: ExpenseCategory[]): boolean {
  if (active) return active !== key;
  return selected.length > 0 && !selected.includes(key);
}

function onActivateKey(e: React.KeyboardEvent, action: () => void) {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    action();
  }
}

/* ── Columns ── */

function ColumnChart({ slices, active, onActive, selected, onToggle }: ChartProps) {
  // Largest first reads easiest; colour still follows the category, not the rank
  const sorted = [...slices].sort((a, b) => b.amount - a.amount);
  const max = niceMax(sorted[0]?.amount ?? 0);
  const ticks = [max, max / 2, 0];

  return (
    <div className="flex gap-2 sm:gap-3">
      {/* Y axis */}
      <div className="relative w-12 shrink-0 h-52 text-[11px] text-ink-3 tabular" aria-hidden>
        {ticks.map((t) => (
          <span key={t} className="absolute right-0 -translate-y-1/2" style={{ top: `${(1 - t / max) * 100}%` }}>
            {formatCompact(t)}
          </span>
        ))}
      </div>

      <div className="flex-1 min-w-0">
        <div className="relative h-52">
          {/* Recessive gridlines */}
          {ticks.map((t) => (
            <div
              key={t}
              className={`absolute inset-x-0 ${t === 0 ? 'border-t border-line-strong' : 'border-t border-dashed border-line'}`}
              style={{ top: `${(1 - t / max) * 100}%` }}
              aria-hidden
            />
          ))}

          <ul className="absolute inset-0 flex items-end justify-center gap-3 sm:gap-4 px-2" aria-label="Расходы по категориям">
            {sorted.map((s) => {
              const cfg = CATEGORIES[s.key];
              const dimmed = isDimmed(s.key, active, selected);
              const isActive = active === s.key;
              const isSelected = selected.includes(s.key);
              return (
                <li
                  key={s.key}
                  tabIndex={0}
                  role="button"
                  aria-pressed={isSelected}
                  aria-label={`${cfg.label}: ${formatCurrency(s.amount)}, ${Math.round(s.share * 100)}%`}
                  onClick={() => onToggle(s.key)}
                  onKeyDown={(e) => onActivateKey(e, () => onToggle(s.key))}
                  onMouseEnter={() => onActive(s.key)}
                  onMouseLeave={() => onActive(null)}
                  onFocus={() => onActive(s.key)}
                  onBlur={() => onActive(null)}
                  className="relative h-full flex-1 max-w-24 flex flex-col justify-end items-center cursor-pointer focus-visible:outline-none group"
                >
                  {isActive && <Tooltip slice={s} />}
                  <span className={`text-xs font-semibold text-ink tabular mb-1 whitespace-nowrap transition-opacity ${dimmed ? 'opacity-40' : ''}`}>
                    {formatCompact(s.amount)}
                  </span>
                  <span
                    className={`w-full rounded-t-xl transition-[opacity,outline-color] duration-200 group-focus-visible:ring-2 group-focus-visible:ring-[var(--focus)]
                      outline-2 outline-offset-2 ${isSelected ? 'outline-[var(--ink)]' : 'outline-transparent'} ${dimmed ? 'opacity-35' : ''}`}
                    style={{ height: `${(s.amount / max) * 100}%`, background: cfg.color, boxShadow: 'inset 0 0 0 1.5px rgba(255,255,255,0.45)' }}
                  />
                </li>
              );
            })}
          </ul>
        </div>

        {/* Category labels under the baseline */}
        <div className="flex justify-center gap-3 sm:gap-4 px-2 mt-2" aria-hidden>
          {sorted.map((s) => (
            <span
              key={s.key}
              className={`flex-1 max-w-24 text-center text-xs truncate transition-opacity
                ${selected.includes(s.key) ? 'text-ink font-semibold' : 'text-ink-2'} ${isDimmed(s.key, active, selected) ? 'opacity-50' : ''}`}
            >
              {CATEGORIES[s.key].label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function Tooltip({ slice }: { slice: Slice }) {
  const cfg = CATEGORIES[slice.key];
  return (
    <span
      role="tooltip"
      className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 z-10 whitespace-nowrap rounded-xl bg-ink text-surface px-3 py-2 text-[13px] shadow-[var(--shadow-pop)] animate-fade-in pointer-events-none"
    >
      <span className="flex items-center gap-1.5 font-semibold">
        <span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: cfg.color }} aria-hidden />
        {cfg.label}
      </span>
      <span className="block tabular mt-0.5">{formatCurrency(slice.amount)}</span>
      <span className="block text-white/70">
        {Math.round(slice.share * 100)}%, {slice.count} {plural(slice.count, 'операция', 'операции', 'операций')}
      </span>
    </span>
  );
}

/* ── Donut ── */

const SIZE = 220;
const RADIUS = 82;
const STROKE = 32;
const GAP = 6; // visible breathing room between rounded segment ends
const CIRC = 2 * Math.PI * RADIUS;

function DonutChart({ slices, total, active, onActive, selected, onToggle }: ChartProps & { total: number }) {
  // Segments grow from zero after mount
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(id);
  }, []);

  // Fixed category order around the circle: neighbouring colours are the validated adjacent pairs
  const segments = slices.map((s, i) => ({
    slice: s,
    start: slices.slice(0, i).reduce((sum, prev) => sum + prev.share * CIRC, 0),
    length: s.share * CIRC,
  }));
  const gap = slices.length > 1 ? GAP : 0;
  const focus = active ? slices.find((s) => s.key === active) : null;

  return (
    <figure className="category-donut-layout">
      <div className="category-donut-visual">
        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="category-donut-svg -rotate-90" role="img"
          aria-label={`Расходы по категориям, всего ${formatCurrency(total)}`}>
          <circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill="none" stroke="var(--track)" strokeWidth={STROKE} />
          {segments.map(({ slice, start, length }) => {
            const visible = Math.max(length - gap, 0.5);
            const isActive = active === slice.key;
            const isSelected = selected.includes(slice.key);
            return (
              <circle
                key={slice.key}
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={isActive ? RADIUS + 2 : RADIUS}
                fill="none"
                stroke={CATEGORIES[slice.key].color}
                strokeWidth={isActive ? STROKE + 8 : isSelected ? STROKE + 4 : STROKE}
                strokeLinecap="round"
                strokeDasharray={drawn ? `${visible} ${CIRC - visible}` : `0 ${CIRC}`}
                strokeDashoffset={-(start + gap / 2)}
                opacity={isDimmed(slice.key, active, selected) ? 0.35 : 1}
                tabIndex={0}
                role="button"
                aria-pressed={isSelected}
                aria-label={`${CATEGORIES[slice.key].label}: ${formatCurrency(slice.amount)}, ${Math.round(slice.share * 100)}%`}
                className="category-donut-segment"
                onMouseEnter={() => onActive(slice.key)}
                onMouseLeave={() => onActive(null)}
                onFocus={() => onActive(slice.key)}
                onBlur={() => onActive(null)}
                onClick={() => onToggle(slice.key)}
                onKeyDown={(event) => onActivateKey(event, () => onToggle(slice.key))}
              />
            );
          })}
        </svg>
        <div className="category-donut-center" aria-live="polite">
          <span className="category-donut-center-label">{focus ? CATEGORIES[focus.key].label : 'Всего за месяц'}</span>
          <strong>{formatCurrency(focus ? focus.amount : total)}</strong>
          <span className="category-donut-center-meta">{focus ? `${Math.round(focus.share * 100)}% расходов` : 'Текущий период'}</span>
        </div>
      </div>

      <figcaption className="category-donut-legend">
        <ul>
        {slices.map((s) => {
          const cfg = CATEGORIES[s.key];
          const isActive = active === s.key;
          const isSelected = selected.includes(s.key);
          return (
            <li key={s.key}>
              <T
                as="button"
                font="Body/Body 2 Short"
                type="button"
                aria-pressed={isSelected}
                onClick={() => onToggle(s.key)}
                onMouseEnter={() => onActive(s.key)}
                onMouseLeave={() => onActive(null)}
                onFocus={() => onActive(s.key)}
                onBlur={() => onActive(null)}
                className={`category-donut-legend-row ${isActive || isSelected ? 'is-active' : ''} ${isDimmed(s.key, active, selected) ? 'is-dimmed' : ''}`}
              >
                <CategoryIcon category={s.key} size="sm" />
                <span className="category-donut-legend-copy">
                  <span className="category-donut-legend-topline">
                    <span className={isSelected ? 'font-semibold' : ''}>{cfg.label}</span>
                    <span className="tabular whitespace-nowrap">{formatCurrency(s.amount)}</span>
                  </span>
                  <span className="category-donut-legend-progress" aria-hidden>
                    <span style={{ width: `${s.share * 100}%`, background: cfg.color }} />
                  </span>
                </span>
                <span className="category-donut-legend-percent tabular">{Math.round(s.share * 100)}%</span>
              </T>
            </li>
          );
        })}
        </ul>
      </figcaption>
      <div className="sr-only">
        <table>
          <caption>Расходы по категориям</caption>
          <thead><tr><th>Категория</th><th>Операции</th><th>Сумма</th><th>Доля</th></tr></thead>
          <tbody>{slices.map((slice) => <tr key={slice.key}>
            <th>{CATEGORIES[slice.key].label}</th><td>{slice.count}</td><td>{formatCurrency(slice.amount)}</td><td>{Math.round(slice.share * 100)}%</td>
          </tr>)}</tbody>
        </table>
      </div>
    </figure>
  );
}

/* ── Аналитика выбранного периода: категории в кольце, даты в столбцах ── */

export type AnalyticsPeriod = 'year' | 'month' | 'week';
export type AnalyticsChartView = 'pie' | 'bar';

interface PeriodSpendingChartProps {
  expenses: Expense[];
  period: AnalyticsPeriod;
  anchor: string;
  view: AnalyticsChartView;
  periodLabel: string;
}

interface DateBucket {
  key: string;
  label: string;
  fullLabel: string;
  start: string;
  end: string;
  amountKop: number;
  current: boolean;
}

interface CategoryAmount {
  key: ExpenseCategory;
  amountKop: number;
  percent: number;
}

export function PeriodSpendingChart({ expenses, period, anchor, view, periodLabel }: PeriodSpendingChartProps) {
  const [activeBucket, setActiveBucket] = useState<number | null>(null);
  const [activeCategory, setActiveCategory] = useState<ExpenseCategory | null>(null);
  const bounds = useMemo(() => periodBounds(period, anchor), [period, anchor]);
  const selected = useMemo(
    () => expenses.filter((expense) => expense.date >= bounds.start && expense.date < bounds.end),
    [expenses, bounds],
  );
  const totalKop = selected.reduce((sum, expense) => sum + Math.round(expense.amount * 100), 0);
  const categories = useMemo(() => categoryAmounts(selected), [selected]);
  const buckets = useMemo(() => dateBuckets(period, anchor, selected), [period, anchor, selected]);

  if (totalKop === 0) {
    return <p className="py-12 text-center text-sm text-ink-2">За выбранный период трат не было.</p>;
  }

  return view === 'pie' ? (
    <PeriodDonut categories={categories} totalKop={totalKop} active={activeCategory}
      onActive={setActiveCategory} periodLabel={periodLabel} />
  ) : (
    <PeriodBars buckets={buckets} active={activeBucket} onActive={setActiveBucket} />
  );
}

function categoryAmounts(expenses: Expense[]): CategoryAmount[] {
  const totals = new Map<ExpenseCategory, number>();
  for (const expense of expenses) {
    totals.set(expense.category, (totals.get(expense.category) ?? 0) + Math.round(expense.amount * 100));
  }
  const total = [...totals.values()].reduce((sum, amount) => sum + amount, 0);
  return [...totals]
    .map(([key, amountKop]) => ({ key, amountKop, percent: total ? amountKop * 100 / total : 0 }))
    .sort((left, right) => right.amountKop - left.amountKop);
}

function PeriodDonut({ categories, totalKop, active, onActive, periodLabel }: {
  categories: CategoryAmount[];
  totalKop: number;
  active: ExpenseCategory | null;
  onActive: (key: ExpenseCategory | null) => void;
  periodLabel: string;
}) {
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(id);
  }, []);
  const circumference = 2 * Math.PI * RADIUS;
  const gap = categories.length > 1 ? GAP : 0;
  const focused = categories.find((item) => item.key === active) ?? null;

  return (
    <figure aria-labelledby="period-donut-caption" className="category-donut-layout category-donut-layout-analytics">
      <div className="category-donut-visual">
        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="category-donut-svg -rotate-90" role="img"
          aria-label={`Расходы по категориям, всего ${formatCurrency(totalKop / 100)}`}>
          <circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill="none" stroke="var(--track)" strokeWidth={STROKE} />
          {categories.map((item, index) => {
            const length = item.percent / 100 * circumference;
            const start = categories.slice(0, index)
              .reduce((sum, previous) => sum + previous.percent / 100 * circumference, 0);
            const visible = Math.max(length - gap, 0.5);
            const config = CATEGORIES[item.key];
            return (
              <circle
                key={item.key}
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={active === item.key ? RADIUS + 2 : RADIUS}
                fill="none"
                stroke={config.color}
                strokeWidth={active === item.key ? STROKE + 8 : STROKE}
                strokeLinecap="round"
                strokeDasharray={drawn ? `${visible} ${circumference - visible}` : `0 ${circumference}`}
                strokeDashoffset={-(start + gap / 2)}
                tabIndex={0}
                role="button"
                aria-pressed={active === item.key}
                aria-label={`${config.label}: ${formatCurrency(item.amountKop / 100)}, ${formatPercentValue(item.percent)}`}
                onMouseEnter={() => onActive(item.key)}
                onMouseLeave={() => onActive(null)}
                onFocus={() => onActive(item.key)}
                onBlur={() => onActive(null)}
                onClick={() => onActive(active === item.key ? null : item.key)}
                onKeyDown={(event) => onActivateKey(event, () => onActive(active === item.key ? null : item.key))}
                className="category-donut-segment"
                opacity={active && active !== item.key ? 0.38 : 1}
              >
                <title>{config.label}: {formatCurrency(item.amountKop / 100)}</title>
              </circle>
            );
          })}
        </svg>
        <div className="category-donut-center" aria-live="polite">
          <span className="category-donut-center-label">{focused ? CATEGORIES[focused.key].label : 'Всего'}</span>
          <strong>{formatCurrency((focused?.amountKop ?? totalKop) / 100)}</strong>
          <span className="category-donut-center-meta">
            {focused ? `${formatPercentValue(focused.percent)} расходов` : periodLabel}
          </span>
        </div>
      </div>
      <figcaption id="period-donut-caption" className="category-donut-legend">
        <ul>
          {categories.map((item) => {
            const config = CATEGORIES[item.key];
            return (
              <li key={item.key}>
                <button type="button" aria-pressed={active === item.key}
                  className={`category-donut-legend-row ${active === item.key ? 'is-active' : ''} ${active && active !== item.key ? 'is-dimmed' : ''}`}
                  onMouseEnter={() => onActive(item.key)} onMouseLeave={() => onActive(null)}
                  onFocus={() => onActive(item.key)} onBlur={() => onActive(null)}
                  onClick={() => onActive(active === item.key ? null : item.key)}>
                  <CategoryIcon category={item.key} size="sm" />
                  <span className="category-donut-legend-copy">
                    <span className="category-donut-legend-topline">
                      <span>{config.label}</span>
                      <span className="tabular whitespace-nowrap">{formatCurrency(item.amountKop / 100)}</span>
                    </span>
                    <span className="category-donut-legend-progress" aria-hidden>
                      <span style={{ width: `${item.percent}%`, background: config.color }} />
                    </span>
                  </span>
                  <span className="category-donut-legend-percent tabular">{formatPercentValue(item.percent)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </figcaption>
      <AccessibleCategoryTable categories={categories} />
    </figure>
  );
}

function PeriodBars({ buckets, active, onActive }: {
  buckets: DateBucket[];
  active: number | null;
  onActive: (index: number | null) => void;
}) {
  const maximum = Math.max(1, ...buckets.map((bucket) => bucket.amountKop));
  const chartLeft = 54;
  const chartRight = 704;
  const chartTop = 20;
  const baseline = 198;
  const plotHeight = baseline - chartTop;
  const slot = (chartRight - chartLeft) / buckets.length;
  const barWidth = Math.max(8, Math.min(38, slot * 0.62));
  const focused = active === null ? null : buckets[active];

  return (
    <figure aria-labelledby="period-bars-caption">
      <div className="overflow-x-auto pb-1">
        <svg viewBox="0 0 720 250" className="min-w-[620px] w-full" role="img"
          aria-label="Расходы по датам выбранного периода">
          {[0, 0.5, 1].map((ratio) => {
            const y = baseline - plotHeight * ratio;
            return (
              <g key={ratio} aria-hidden>
                <line x1={chartLeft} x2={chartRight} y1={y} y2={y} stroke="var(--line)" strokeDasharray={ratio ? '4 5' : undefined} />
                <text x={chartLeft - 8} y={y + 4} textAnchor="end" fill="var(--ink-3)" fontSize="10">
                  {formatCompact(maximum * ratio / 100)}
                </text>
              </g>
            );
          })}
          {buckets.map((bucket, index) => {
            const height = bucket.amountKop ? Math.max(3, bucket.amountKop / maximum * plotHeight) : 0;
            const x = chartLeft + slot * index + (slot - barWidth) / 2;
            const y = baseline - height;
            const isActive = active === index;
            return (
              <g key={bucket.key} tabIndex={0} role="button"
                aria-label={`${bucket.fullLabel}: ${formatCurrency(bucket.amountKop / 100)}`}
                onMouseEnter={() => onActive(index)} onMouseLeave={() => onActive(null)}
                onFocus={() => onActive(index)} onBlur={() => onActive(null)}
                onClick={() => onActive(isActive ? null : index)}
                className="cursor-pointer focus-visible:outline-none">
                <rect x={x} y={y} width={barWidth} height={height} rx="5"
                  fill={bucket.current ? 'var(--accent)' : 'var(--cat-housing)'}
                  opacity={active !== null && !isActive ? 0.42 : bucket.current ? 1 : 0.72}
                  stroke={isActive ? 'var(--ink)' : bucket.current ? 'var(--accent-ink)' : 'transparent'}
                  strokeWidth="2" />
                <rect x={chartLeft + slot * index} y={chartTop} width={slot} height={baseline - chartTop} fill="transparent" />
                <text x={chartLeft + slot * (index + 0.5)} y="220" textAnchor="middle"
                  fill={bucket.current ? 'var(--accent-ink)' : 'var(--ink-3)'}
                  fontSize={buckets.length > 12 ? '9' : '11'} fontWeight={bucket.current ? '700' : '400'}>
                  {bucket.label}
                </text>
                <title>{bucket.fullLabel}: {formatCurrency(bucket.amountKop / 100)}</title>
              </g>
            );
          })}
          {focused && (
            <text x="360" y="13" textAnchor="middle" fill="var(--ink)" fontSize="12" fontWeight="600">
              {focused.fullLabel}: {formatCurrency(focused.amountKop / 100)}
            </text>
          )}
        </svg>
      </div>
      <figcaption id="period-bars-caption" className="mt-2 text-center text-sm text-ink-2" role="status">
        {focused ? `${focused.fullLabel}: ${formatCurrency(focused.amountKop / 100)}` : 'Наведите или нажмите на столбец, чтобы увидеть сумму'}
      </figcaption>
      <table className="sr-only">
        <caption>Расходы по датам выбранного периода</caption>
        <thead><tr><th>Период</th><th>Сумма</th></tr></thead>
        <tbody>{buckets.map((bucket) => <tr key={bucket.key}><th>{bucket.fullLabel}</th><td>{formatCurrency(bucket.amountKop / 100)}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}

function AccessibleCategoryTable({ categories }: { categories: CategoryAmount[] }) {
  return (
    <div className="sr-only">
      <table>
        <caption>Расходы по категориям выбранного периода</caption>
        <thead><tr><th>Категория</th><th>Сумма</th><th>Доля</th></tr></thead>
        <tbody>{categories.map((item) => (
          <tr key={item.key}><th>{CATEGORIES[item.key].label}</th><td>{formatCurrency(item.amountKop / 100)}</td><td>{formatPercentValue(item.percent)}</td></tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function periodBounds(period: AnalyticsPeriod, anchor: string): { start: string; end: string } {
  if (period === 'year') {
    const year = Number(anchor.slice(0, 4));
    return { start: `${year}-01-01`, end: `${year + 1}-01-01` };
  }
  if (period === 'month') {
    const month = anchor.slice(0, 7);
    return { start: `${month}-01`, end: shiftIsoMonth(month) };
  }
  const start = startOfWeek(anchor);
  return { start, end: shiftIsoDay(start, 7) };
}

function dateBuckets(period: AnalyticsPeriod, anchor: string, expenses: Expense[]): DateBucket[] {
  const today = todayISO();
  if (period === 'year') {
    const year = Number(anchor.slice(0, 4));
    return Array.from({ length: 12 }, (_, index) => {
      const month = String(index + 1).padStart(2, '0');
      const start = `${year}-${month}-01`;
      const end = index === 11 ? `${year + 1}-01-01` : `${year}-${String(index + 2).padStart(2, '0')}-01`;
      return bucket(start, end, SHORT_MONTH_LABELS[index], MONTH_LABELS[index], expenses, today);
    });
  }
  if (period === 'month') {
    const month = anchor.slice(0, 7);
    const [year, value] = month.split('-').map(Number);
    const days = new Date(Date.UTC(year, value, 0)).getUTCDate();
    return Array.from({ length: Math.ceil(days / 7) }, (_, index) => {
      const first = index * 7 + 1;
      const last = Math.min(first + 6, days);
      const start = `${month}-${String(first).padStart(2, '0')}`;
      const end = last === days ? shiftIsoMonth(month) : `${month}-${String(last + 1).padStart(2, '0')}`;
      return bucket(start, end, `${first}–${last}`, `${first}–${last} ${MONTH_GENITIVE[value - 1]}`, expenses, today);
    });
  }
  const start = startOfWeek(anchor);
  return Array.from({ length: 7 }, (_, index) => {
    const day = shiftIsoDay(start, index);
    const end = shiftIsoDay(day, 1);
    const date = new Date(`${day}T12:00:00Z`);
    const label = new Intl.DateTimeFormat('ru-RU', { weekday: 'short', timeZone: 'UTC' }).format(date).replace('.', '');
    const fullLabel = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(date);
    return bucket(day, end, label, fullLabel, expenses, today);
  });
}

function bucket(start: string, end: string, label: string, fullLabel: string, expenses: Expense[], today: string): DateBucket {
  return {
    key: start,
    label,
    fullLabel,
    start,
    end,
    amountKop: expenses
      .filter((expense) => expense.date >= start && expense.date < end)
      .reduce((sum, expense) => sum + Math.round(expense.amount * 100), 0),
    current: today >= start && today < end,
  };
}

function startOfWeek(iso: string): string {
  const date = new Date(`${iso}T12:00:00Z`);
  const offset = (date.getUTCDay() + 6) % 7;
  return shiftIsoDay(iso, -offset);
}

function shiftIsoDay(iso: string, days: number): string {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function shiftIsoMonth(month: string): string {
  const [year, value] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, value, 1));
  return date.toISOString().slice(0, 10);
}

function formatPercentValue(value: number): string {
  return `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(value)}%`;
}

const SHORT_MONTH_LABELS = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const MONTH_LABELS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const MONTH_GENITIVE = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
