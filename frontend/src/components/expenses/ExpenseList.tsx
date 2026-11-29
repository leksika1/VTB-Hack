import { T } from '@admiral-ds/react-ui';
import { useMemo } from 'react';
import { Calendar, ChevronRight } from '../ui/icons';
import type { Expense } from '../../types';
import { CATEGORIES } from '../../utils/categories';
import { formatCurrency, sumAmounts } from '../../utils/currency';
import { formatDateShort, formatDayHeading } from '../../utils/date';
import { useUIStore } from '../../store/uiStore';
import { CategoryIcon } from '../ui/Misc';

/** Compact operation row; details and actions open on tap */
export function ExpenseRow({ expense, showDate, overview = false }: {
  expense: Expense;
  showDate?: boolean;
  overview?: boolean;
}) {
  const openModal = useUIStore((s) => s.openModal);
  const cfg = CATEGORIES[expense.category];

  return (
    <li>
      <T
        as="button"
        font="Body/Body 1 Short"
        type="button"
        onClick={() => openModal({ type: 'expenseDetails', expenseId: expense.id })}
        className={`expense-row w-full flex items-center gap-3 px-1 py-2.5 rounded-xl text-left hover:bg-surface-muted transition-colors ${overview ? 'expense-row-overview' : ''}`}
      >
        <CategoryIcon category={expense.category} />
        <span className="flex-1 min-w-0">
          <span className="block wrap-anywhere text-[15px] font-medium text-ink" title={expense.title}>
            {expense.title}
          </span>
          <span className="block truncate text-[13px] text-ink-2">
            {cfg.label}
            {showDate && `${overview ? ' · ' : ', '}${formatDateShort(expense.date)}`}
          </span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-[15px] font-semibold text-ink tabular whitespace-nowrap">
          {expense.paymentId && <Calendar size={14} className="text-ink-3" aria-label="Обязательный платёж" />}
          −{formatCurrency(expense.amount)}
        </span>
        {!overview && <ChevronRight size={18} className="text-ink-3 shrink-0 hidden sm:block" aria-hidden />}
      </T>
    </li>
  );
}

/** Flat list (for short «последние операции») */
export function ExpenseList({ expenses, showDate, overview = false }: {
  expenses: Expense[];
  showDate?: boolean;
  overview?: boolean;
}) {
  return (
    <ul className="expense-list">
      {expenses.map((e) => (
        <ExpenseRow key={e.id} expense={e} showDate={showDate} overview={overview} />
      ))}
    </ul>
  );
}

/** History grouped by day, newest first. Expects sorted input. */
export function ExpenseDayGroups({ expenses, overview = false }: { expenses: Expense[]; overview?: boolean }) {
  const groups = useMemo(() => {
    const map = new Map<string, Expense[]>();
    for (const e of expenses) {
      const list = map.get(e.date);
      if (list) list.push(e);
      else map.set(e.date, [e]);
    }
    return Array.from(map.entries());
  }, [expenses]);

  return (
    <div className={overview ? 'expense-day-groups expense-day-groups-overview' : 'expense-day-groups space-y-5'}>
      {groups.map(([date, items]) => (
        <section key={date} aria-label={formatDayHeading(date)}>
          <div className="mb-1 flex items-baseline justify-between gap-3 px-1 py-2">
            <h3 className="text-sm font-semibold text-ink-2">{formatDayHeading(date)}</h3>
            <span className="text-sm text-ink-3 tabular">−{formatCurrency(sumAmounts(items.map((expense) => expense.amount)))}</span>
          </div>
          <ExpenseList expenses={items} overview={overview} />
        </section>
      ))}
    </div>
  );
}
