import { Option, SegmentedControl, SegmentedControlItem, Select } from '@admiral-ds/react-ui';
import { useId, useState } from 'react';
import type { Payment } from '../types';
import { useAnalytics } from '../hooks/useServerData';
import { useDataStore } from '../store/dataStore';
import { useUIStore } from '../store/uiStore';
import { formatMonthLower, todayISO } from '../utils/date';
import { FamilyContributionsCard } from '../components/account/FamilyAccountCard';
import { GoalsCard } from '../components/goals/GoalsCard';
import { PaymentList } from '../components/payments/PaymentList';
import { Button, IconButton } from '../components/ui/Button';
import { Card, PageHeader, SectionHeader } from '../components/ui/Card';
import { OperationsHistory } from '../components/expenses/OperationsHistory';
import {
  PeriodSpendingChart,
  type AnalyticsChartView,
  type AnalyticsPeriod,
} from '../components/expenses/SpendingCharts';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/Feedback';
import { BarChart, Calendar, ChartPie, ChevronLeft, ChevronRight, Refresh } from '../components/ui/icons';
import { MonthSwitcher } from '../components/ui/Misc';

export function AnalyticsPage() {
  const month = useUIStore((state) => state.monthKey);
  const expenses = useDataStore((state) => state.expenses);
  const analytics = useAnalytics(month, 6);
  const [period, setPeriod] = useState<AnalyticsPeriod>('month');
  const [view, setView] = useState<AnalyticsChartView>('pie');
  const [week, setWeek] = useState(todayISO);
  const anchor = period === 'week' ? week : `${month}-15`;

  return (
    <>
      <PageHeader title="Аналитика" />

      <div className="space-y-5">
        <PeriodAnalyticsCard
          expenses={expenses}
          period={period}
          view={view}
          anchor={anchor}
          week={week}
          onPeriod={setPeriod}
          onView={setView}
          onWeek={setWeek}
        />

        {!analytics.data && analytics.loading && <AnalyticsSkeleton />}
        {!analytics.data && analytics.error && (
          <Card className="p-5">
            <ErrorState message={analytics.error} retrying={analytics.loading}
              onRetry={() => void analytics.refetch()} />
          </Card>
        )}

        {analytics.data && (
          <>
            {analytics.error && (
              <Card className="flex flex-wrap items-center justify-between gap-3 px-4 py-3" tone="accent">
                <p role="alert" className="text-sm text-ink">Не удалось обновить сводные блоки аналитики.</p>
                <Button size="sm" variant="secondary" icon={<Refresh size={15} />}
                  loading={analytics.loading} onClick={() => void analytics.refetch()}>Повторить</Button>
              </Card>
            )}
            <FamilyContributionsCard month={month} summary={analytics.data.account} detailed />
            <PaymentsCard month={month} payments={analytics.data.payments} />
            <GoalsCard />
            <OperationsHistory showCharts={false} />
          </>
        )}
      </div>
    </>
  );
}

function PeriodAnalyticsCard({ expenses, period, view, anchor, week, onPeriod, onView, onWeek }: {
  expenses: import('../types').Expense[];
  period: AnalyticsPeriod;
  view: AnalyticsChartView;
  anchor: string;
  week: string;
  onPeriod: (period: AnalyticsPeriod) => void;
  onView: (view: AnalyticsChartView) => void;
  onWeek: (week: string) => void;
}) {
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-wrap gap-3">
            <PeriodSwitcher value={period} onChange={onPeriod} />
            <PeriodSelector period={period} week={week} onWeek={onWeek} />
          </div>
          <ChartSwitcher value={view} onChange={onView} />
        </div>
        <SectionHeader
          title={view === 'pie' ? 'Расходы по категориям' : 'Расходы по датам'}
          subtitle={periodSubtitle(period, anchor)}
        />
        <PeriodSpendingChart expenses={expenses} period={period} anchor={anchor} view={view}
          periodLabel={periodSubtitle(period, anchor)} />
      </div>
    </Card>
  );
}

const PERIODS: { value: AnalyticsPeriod; label: string }[] = [
  { value: 'year', label: 'Год' },
  { value: 'month', label: 'Месяц' },
  { value: 'week', label: 'Неделя' },
];

function PeriodSwitcher({ value, onChange }: { value: AnalyticsPeriod; onChange: (period: AnalyticsPeriod) => void }) {
  const name = useId();
  return (
    <SegmentedControl dimension="s" appearance="filled" aria-label="Период аналитики">
      {PERIODS.map((option) => (
        <SegmentedControlItem key={option.value} name={name} value={option.value}
          checked={value === option.value} onChange={() => onChange(option.value)}>
          {option.label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}

function ChartSwitcher({ value, onChange }: { value: AnalyticsChartView; onChange: (view: AnalyticsChartView) => void }) {
  const name = useId();
  return (
    <SegmentedControl dimension="s" appearance="filled" aria-label="Тип диаграммы">
      <SegmentedControlItem name={name} value="pie" checked={value === 'pie'}
        iconStart={<ChartPie size={18} />} onChange={() => onChange('pie')}>
        Круговая
      </SegmentedControlItem>
      <SegmentedControlItem name={name} value="bar" checked={value === 'bar'}
        iconStart={<BarChart size={18} />} onChange={() => onChange('bar')}>
        Столбцы
      </SegmentedControlItem>
    </SegmentedControl>
  );
}

function PeriodSelector({ period, week, onWeek }: {
  period: AnalyticsPeriod;
  week: string;
  onWeek: (week: string) => void;
}) {
  const month = useUIStore((state) => state.monthKey);
  const setMonth = useUIStore((state) => state.setMonthKey);
  const currentYear = Number(todayISO().slice(0, 4));

  if (period === 'month') return <MonthSwitcher />;
  if (period === 'year') {
    const selectedYear = month.slice(0, 4);
    return (
      <Select dimension="s" aria-label="Год аналитики" value={selectedYear}
        onChange={(event) => setMonth(`${event.target.value}-${month.slice(5, 7)}`)}>
        {Array.from({ length: currentYear - 1999 }, (_, index) => String(currentYear - index)).map((year) => (
          <Option key={year} value={year}>{year}</Option>
        ))}
      </Select>
    );
  }
  return (
    <div className="inline-flex min-h-11 items-center rounded-xl bg-surface-muted px-1" aria-label="Выбор недели">
      <IconButton label="Предыдущая неделя" className="!size-10" onClick={() => onWeek(shiftDay(week, -7))}>
        <ChevronLeft size={18} />
      </IconButton>
      <span className="min-w-32 px-2 text-center text-sm font-medium text-ink">{weekRangeLabel(week)}</span>
      <IconButton label="Следующая неделя" className="!size-10" onClick={() => onWeek(shiftDay(week, 7))}>
        <ChevronRight size={18} />
      </IconButton>
    </div>
  );
}

function PaymentsCard({ month, payments }: { month: string; payments: Payment[] }) {
  return (
    <Card className="p-5">
      <SectionHeader title="Платежи месяца" subtitle={payments.length > 0 ? formatMonthLower(month) : undefined} />
      {payments.length > 0
        ? <PaymentList payments={payments} />
        : <EmptyState compact icon={<Calendar size={22} />} title="Платежей в этом месяце нет" />}
    </Card>
  );
}

function AnalyticsSkeleton() {
  return (
    <div className="space-y-5" aria-label="Загрузка сводных блоков аналитики" aria-busy="true">
      <div className="grid gap-5 lg:grid-cols-2">
        <Skeleton className="h-48 w-full rounded-[var(--radius-card)]" />
        <Skeleton className="h-48 w-full rounded-[var(--radius-card)]" />
      </div>
    </div>
  );
}

function periodSubtitle(period: AnalyticsPeriod, anchor: string): string {
  if (period === 'year') return `${anchor.slice(0, 4)} год`;
  if (period === 'month') return formatMonthLower(anchor.slice(0, 7));
  return weekRangeLabel(anchor);
}

function weekRangeLabel(anchor: string): string {
  const start = startOfWeek(anchor);
  const end = shiftDay(start, 6);
  const startDay = Number(start.slice(8, 10));
  const endDay = Number(end.slice(8, 10));
  const startMonth = Number(start.slice(5, 7));
  const endMonth = Number(end.slice(5, 7));
  if (startMonth === endMonth) return `${startDay}–${endDay} ${MONTHS_GENITIVE[endMonth - 1]}`;
  return `${startDay} ${MONTHS_GENITIVE[startMonth - 1]} – ${endDay} ${MONTHS_GENITIVE[endMonth - 1]}`;
}

function startOfWeek(iso: string): string {
  const date = new Date(`${iso}T12:00:00Z`);
  return shiftDay(iso, -((date.getUTCDay() + 6) % 7));
}

function shiftDay(iso: string, days: number): string {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const MONTHS_GENITIVE = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
];
