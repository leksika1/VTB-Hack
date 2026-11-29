import { FamilyAccountCard, FamilyContributionsCard } from '../components/account/FamilyAccountCard';
import { PersonAdd, Refresh } from '../components/ui/icons';
import { useMonthSummary } from '../hooks/useMonthSummary';
import { useMonthChanged } from '../hooks/useMonthChanged';
import { useAnalytics } from '../hooks/useServerData';
import { useUIStore } from '../store/uiStore';
import { useFamilyStore } from '../store/familyStore';
import { formatMonthLower } from '../utils/date';
import { formatCurrency } from '../utils/currency';
import { CATEGORIES } from '../utils/categories';
import { Card, PageHeader, SectionHeader } from '../components/ui/Card';
import { Avatar, CategoryIcon, MonthSwitcher } from '../components/ui/Misc';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/Feedback';
import { EmptyIllustration } from '../components/ui/Illustrations';
import { ExpenseDayGroups } from '../components/expenses/ExpenseList';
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
        <div className="overview-columns">
          <div className="overview-stack overview-left-stack min-w-0">
            <div className="overview-account"><FamilyAccountCard /></div>

            <div key={`operations-${monthKey}`} className={`overview-operations ${monthIn}`}>
              <Card className="overview-card">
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
                  <ExpenseDayGroups expenses={recent} overview />
                ) : (
                  <EmptyState
                    compact
                    icon={<EmptyIllustration kind="operations" />}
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
            <div key={`categories-${monthKey}`} className={`overview-categories ${monthIn}`}><SpendingSummaryCard /></div>
            <div key={`payments-${monthKey}`} className={`overview-payments ${monthIn}`}><UpcomingPaymentsCard /></div>
            <div className="overview-contributions"><FamilyContributionsCard month={monthKey} /></div>
            <div className="overview-goals"><GoalsCard /></div>
            <div className="overview-family"><FamilyStatusCard /></div>
          </aside>
        </div>
      </div>
    </>
  );
}

function SpendingSummaryCard() {
  const monthKey = useUIStore((s) => s.monthKey);
  const setTab = useUIStore((s) => s.setTab);
  const analytics = useAnalytics(monthKey);
  const categories = analytics.data?.topCategories.slice(0, 3) ?? [];
  const total = analytics.data?.categories.reduce((sum, item) => sum + item.amount, 0) ?? 0;
  const categoryLabel = categories.map((item) =>
    `${CATEGORIES[item.category].label} ${formatPercent(item.percent)}`).join(', ');

  if (analytics.loading && !analytics.data) {
    return (
      <Card className="spending-summary-card" as="div">
        <div className="space-y-3 p-5" aria-label="Загрузка расходов">
          <div className="h-5 w-40 animate-pulse rounded-full bg-surface-muted" />
          <div className="h-8 w-32 animate-pulse rounded-full bg-surface-muted" />
          <div className="h-3 animate-pulse rounded-full bg-surface-muted" />
        </div>
      </Card>
    );
  }

  if (analytics.error && !analytics.data) {
    return (
      <Card className="spending-summary-card p-5">
        <p role="alert" className="text-sm text-danger">{analytics.error}</p>
        <Button className="mt-2" variant="secondary" size="sm" icon={<Refresh size={15} />}
          loading={analytics.loading} onClick={analytics.refetch}>Повторить</Button>
      </Card>
    );
  }

  return (
    <Card className="spending-summary-card" as="div">
      <button type="button" className="spending-summary-button" onClick={() => setTab('analytics')}
        aria-label={`Расходы за ${formatMonthLower(monthKey)}: ${formatCurrency(total)}. Открыть аналитику`}>
        <span className="spending-summary-heading">
          <span className="section-title block text-left text-ink">Расходы за {formatMonthLower(monthKey)}</span>
          <span className="spending-summary-total tabular">{formatCurrency(total)}</span>
        </span>
        {categories.length > 0 ? (
          <>
            <span className="category-segments mt-4" role="img" aria-label={categoryLabel}>
              {categories.map((item) => (
                <span key={item.category}
                  style={{ width: `${item.percent}%`, background: CATEGORIES[item.category].color }} />
              ))}
            </span>
            <span className="spending-summary-categories">
              {categories.map((item) => (
                <span key={item.category} className="spending-summary-category">
                  <CategoryIcon category={item.category} size="sm" />
                  <span className="min-w-0 flex-1 text-left">
                    <span className="block truncate font-medium text-ink">{CATEGORIES[item.category].label}</span>
                    <span className="block text-[13px] text-ink-2">{formatPercent(item.percent)}</span>
                  </span>
                  <span className="tabular font-medium text-ink">{formatCurrency(item.amount)}</span>
                </span>
              ))}
            </span>
          </>
        ) : (
          <span className="mt-4 block rounded-control bg-surface-muted px-4 py-3 text-left text-sm text-ink-2">
            В этом месяце расходов пока нет.
          </span>
        )}
        <span className="spending-summary-link">Подробнее в аналитике</span>
      </button>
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
    <Card className="overview-card">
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
          icon={<EmptyIllustration kind="payments" />}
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
    <Card className="overview-card">
      <SectionHeader title="Семья" />
      <ul className="space-y-2.5">
        {family.members.map((member) => (
          <li key={member.id} className="flex items-center gap-3">
            <Avatar user={member} size="sm" />
            <span className="flex-1 min-w-0 truncate text-ink">{member.name}</span>
            {member.id === currentUserId && <span className="text-sm text-ink-3">Это вы</span>}
            {member.isOwner && <span className="text-sm text-ink-3">Владелец</span>}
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
