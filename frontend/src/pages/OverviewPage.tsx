import { FamilyAccountCard, FamilyContributionsCard } from '../components/account/FamilyAccountCard';
import { Calendar, Receipt, PersonAdd, Refresh } from '../components/ui/icons';
import { useMonthSummary } from '../hooks/useMonthSummary';
import { useMonthChanged } from '../hooks/useMonthChanged';
import { useAnalytics } from '../hooks/useServerData';
import { useUIStore } from '../store/uiStore';
import { useFamilyStore } from '../store/familyStore';
import { formatMonthLower } from '../utils/date';
import { formatCurrency } from '../utils/currency';
import { CATEGORIES } from '../utils/categories';
import { Card, PageHeader, SectionHeader } from '../components/ui/Card';
import { Avatar, MonthSwitcher } from '../components/ui/Misc';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/Feedback';
import { ExpenseList } from '../components/expenses/ExpenseList';
import { PaymentList } from '../components/payments/PaymentList';
import { GoalsCard } from '../components/goals/GoalsCard';

const RECENT_LIMIT = 5;
const PAYMENTS_LIMIT = 3;

export function OverviewPage() {
  return <FamilyOverview />;
}
/** Главный экран активного участника семьи. */
function FamilyOverview() {
  const monthKey = useUIStore((s) => s.monthKey);
  const openModal = useUIStore((s) => s.openModal);
  const setTab = useUIStore((s) => s.setTab);
  const summary = useMonthSummary();
  const recent = summary.expenses.slice(0, RECENT_LIMIT);

  const monthIn = useMonthChanged() ? 'animate-month-in' : '';

  return (
    <>
      <PageHeader title="Обзор">
        <MonthSwitcher />
      </PageHeader>

      <div className="overview-page">
        <FamilyAccountCard />

        <div className="overview-columns">
          <div className="overview-stack overview-left-stack min-w-0">
            <div className="overview-contributions"><FamilyContributionsCard month={monthKey} /></div>

            <div key={`operations-${monthKey}`} className={`overview-operations ${monthIn}`}>
              <Card className="overview-card p-5 sm:p-6">
                <SectionHeader
                  title="Последние операции"
                  action={
                    summary.expenses.length > RECENT_LIMIT && (
                      <Button size="sm" variant="ghost" onClick={() => setTab('records')}>
                        Все записи
                      </Button>
                    )
                  }
                />
                {recent.length > 0 ? (
                  <ExpenseList expenses={recent} showDate overview />
                ) : (
                  <EmptyState
                    compact
                    icon={<Receipt size={22} />}
                    title="Расходов пока нет"
                    description={`Добавьте первую покупку за ${formatMonthLower(monthKey)} — она сразу уменьшит остаток на общем счёте`}
                    action={
                      <Button variant="secondary" onClick={() => openModal({ type: 'expenseForm' })}>
                        Добавить покупку
                      </Button>
                    }
                  />
                )}
              </Card>
            </div>
          </div>

          <aside className="overview-stack overview-right-stack min-w-0">
            <div key={`payments-${monthKey}`} className={`overview-payments ${monthIn}`}><UpcomingPaymentsCard /></div>
            <div key={`categories-${monthKey}`} className={`overview-categories ${monthIn}`}><TopCategoriesCard /></div>
            <div className="overview-goals"><GoalsCard /></div>
            <div className="overview-family"><FamilyStatusCard /></div>
          </aside>
        </div>
      </div>
    </>
  );
}

function TopCategoriesCard() {
  const monthKey = useUIStore((s) => s.monthKey);
  const analytics = useAnalytics(monthKey);
  const categories = analytics.data?.topCategories.slice(0, 3) ?? [];
  const categoryLabel = categories.map((item) =>
    `${CATEGORIES[item.category].label} ${formatPercent(item.percent)}`).join(', ');

  return (
    <Card className="overview-card p-5 sm:p-6">
      <SectionHeader title="Расходы по категориям" />
      {analytics.loading && !analytics.data && (
        <div className="space-y-3" aria-label="Загрузка категорий">
          <div className="h-3 animate-pulse rounded-full bg-surface-muted" />
          <div className="h-12 animate-pulse rounded-control bg-surface-muted" />
        </div>
      )}
      {analytics.error && !analytics.data && (
        <div role="alert" className="py-2 text-sm">
          <p className="text-danger">{analytics.error}</p>
          <Button className="mt-2" variant="secondary" size="sm" icon={<Refresh size={15} />}
            loading={analytics.loading} onClick={analytics.refetch}>Повторить</Button>
        </div>
      )}
      {analytics.data && categories.length === 0 && (
        <p className="py-2 text-ink-2">В этом месяце расходов пока нет.</p>
      )}
      {categories.length > 0 && (
        <>
          <div className="category-segments" role="img" aria-label={categoryLabel}>
            {categories.map((item) => (
              <span key={item.category} style={{ width: `${item.percent}%`, background: CATEGORIES[item.category].color }} />
            ))}
          </div>
          <ul className="category-legend">
            {categories.map((item) => (
              <li key={item.category}>
                <span className="category-dot" style={{ background: CATEGORIES[item.category].color }} aria-hidden />
                <span className="min-w-0 flex-1 text-ink-2">{CATEGORIES[item.category].label} · {formatPercent(item.percent)}</span>
                <span className="tabular font-medium text-ink">{formatCurrency(item.amount)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

const percentFormatter = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
const formatPercent = (value: number) => `${percentFormatter.format(value)}%`;

function UpcomingPaymentsCard() {
  const setTab = useUIStore((s) => s.setTab);
  const openModal = useUIStore((s) => s.openModal);
  const summary = useMonthSummary();
  const upcoming = summary.upcomingPayments.slice(0, PAYMENTS_LIMIT);

  return (
    <Card className="overview-card p-5 sm:p-6">
      <SectionHeader
        title="Ближайшие платежи"
        action={
          <Button size="sm" variant="ghost" onClick={() => setTab('analytics')}>
            Все платежи
          </Button>
        }
      />
      {upcoming.length > 0 ? (
        <PaymentList payments={upcoming} overview />
      ) : (
        <EmptyState
          compact
          icon={<Calendar size={22} />}
          title="Предстоящих платежей нет"
          description="Добавьте аренду, коммунальные услуги или кружки — они появятся в запланированных платежах"
          action={
            <Button variant="secondary" onClick={() => openModal({ type: 'paymentForm' })}>
              Добавить платёжку
            </Button>
          }
        />
      )}
    </Card>
  );
}
function FamilyStatusCard() {
  const family = useFamilyStore((s) => s.family);
  const currentUserId = useFamilyStore((s) => s.currentUserId);
  const openModal = useUIStore((s) => s.openModal);
  if (!family) return null;
  const alone = family.members.length === 1;

  return (
    <Card className="overview-card p-5 sm:p-6">
      <SectionHeader title="Семья" />
      <ul className="space-y-2.5">
        {family.members.map((m) => (
          <li key={m.id} className="flex items-center gap-3">
            <Avatar user={m} size="sm" />
            <span className="flex-1 min-w-0 truncate text-ink">{m.name}</span>
            {m.id === currentUserId && <span className="text-sm text-ink-3">Это вы</span>}
            {m.isOwner && <span className="text-sm text-ink-3">Владелец</span>}
          </li>
        ))}
      </ul>
      {alone && (
        <div className="mt-4 p-4 rounded-xl bg-accent-soft">
          <p className="text-[15px] text-ink">Пока вы ведёте бюджет один. Пригласите партнёра, чтобы планировать вместе.</p>
          <Button className="mt-3" size="sm" icon={<PersonAdd size={16} />} onClick={() => openModal({ type: 'invite' })}>
            Пригласить
          </Button>
        </div>
      )}
    </Card>
  );
}
