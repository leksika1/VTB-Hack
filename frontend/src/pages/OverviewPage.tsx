import { useState } from 'react';
import { FamilyAccountCard, FamilyContributionsCard } from '../components/account/FamilyAccountCard';
import { ArrowRightLeft, Balance, Calendar, PersonAdd, Receipt, Refresh, ShopCart, Update } from '../components/ui/icons';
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
import { Modal } from '../components/ui/Modal';
import { EmptyState } from '../components/ui/Feedback';
import { ExpenseDayGroups } from '../components/expenses/ExpenseList';
import { PaymentList } from '../components/payments/PaymentList';
import { GoalsCard } from '../components/goals/GoalsCard';

const RECENT_LIMIT = 5;
const PAYMENTS_LIMIT = 3;

type StoryAction = 'expense' | 'payment' | 'records' | 'invite';

const PRODUCT_STORIES = [
  {
    id: 'split',
    title: 'Как делится трата',
    icon: ArrowRightLeft,
    tone: 'accent',
    action: 'expense',
    actionLabel: 'Добавить покупку',
    paragraphs: [
      'Покупка из общего счёта сразу уменьшает его остаток. Трату можно оставить общей, разделить поровну между выбранными участниками или указать доли.',
      'Если покупку оплатили лично и добавили из выписки, сумма учитывается в расчёте: заплатившему нужно меньше вносить на общий счёт.',
    ],
  },
  {
    id: 'autopay',
    title: 'Автоплатёж',
    icon: Update,
    tone: 'success',
    action: 'payment',
    actionLabel: 'Добавить платёж',
    paragraphs: [
      'Автоплатёж можно настроить для ЖКУ, мобильной связи, интернета и штрафов. Он работает по дате или после выставления счёта.',
      'Лимит и остаток проверяются до списания. Если денег не хватает или сумма выше лимита, приложение создаёт уведомление вместо оплаты.',
    ],
  },
  {
    id: 'reserve',
    title: 'Резерв под платежи',
    icon: Balance,
    tone: 'warning',
    action: 'payment',
    actionLabel: 'Запланировать платёж',
    paragraphs: [
      'Неоплаченные обязательные платежи месяца попадают в резерв. Поэтому сумма «Можно потратить» уже учитывает деньги, которые скоро понадобятся.',
      'После оплаты резерв снимается, а платёж становится расходом и учитывается один раз. В календаре видны и будущие, и просроченные платежи.',
    ],
  },
  {
    id: 'card-purchases',
    title: 'Покупки по карте',
    icon: ShopCart,
    tone: 'danger',
    action: 'records',
    actionLabel: 'Перейти к покупкам',
    paragraphs: [
      'Покупки можно записывать вручную, добавлять из операций по карте или загружать из выписки. Перед сохранением можно выбрать нужные строки и категорию.',
      'Личную оплату можно поделить с семьёй: она попадёт в расходы и уменьшит сумму, которую оплатившему осталось внести.',
    ],
  },
  {
    id: 'invite',
    title: 'Пригласить семью',
    icon: PersonAdd,
    tone: 'neutral',
    action: 'invite',
    actionLabel: 'Пригласить участника',
    paragraphs: [
      'В семье может быть до десяти участников. Подтверждённые участники вместе ведут бюджет, добавляют записи и видят общий расчёт.',
      'Код и ссылка создают заявку на вступление. Владелец семьи подтверждает её, и только после этого новый участник получает доступ к данным бюджета.',
    ],
  },
] as const satisfies ReadonlyArray<{
  id: string;
  title: string;
  icon: typeof Receipt;
  tone: 'accent' | 'success' | 'warning' | 'danger' | 'neutral';
  action: StoryAction;
  actionLabel: string;
  paragraphs: readonly string[];
}>;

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
        <ProductStories />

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
            <div className="overview-contributions"><FamilyContributionsCard month={monthKey} /></div>
            <div key={`categories-${monthKey}`} className={`overview-categories ${monthIn}`}><TopCategoriesCard /></div>
            <div className="overview-goals"><GoalsCard /></div>
            <div className="overview-family"><FamilyStatusCard /></div>
          </aside>
        </div>
      </div>
    </>
  );
}

function ProductStories() {
  const viewedStories = useUIStore((s) => s.viewedStories);
  const markStoryViewed = useUIStore((s) => s.markStoryViewed);
  const openModal = useUIStore((s) => s.openModal);
  const setTab = useUIStore((s) => s.setTab);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = PRODUCT_STORIES.find((story) => story.id === selectedId);

  const openStory = (storyId: string) => {
    markStoryViewed(storyId);
    setSelectedId(storyId);
  };

  const runAction = (action: StoryAction) => {
    setSelectedId(null);
    if (action === 'records') {
      setTab('records');
      return;
    }
    if (action === 'expense') openModal({ type: 'expenseForm' });
    if (action === 'payment') openModal({ type: 'paymentForm' });
    if (action === 'invite') openModal({ type: 'invite' });
  };

  return (
    <>
      <section className="overview-stories" aria-labelledby="overview-stories-title">
        <SectionHeader id="overview-stories-title" title="Полезное" />
        <div className="stories-rail">
          {PRODUCT_STORIES.map((story) => {
            const Icon = story.icon;
            const viewed = viewedStories.includes(story.id);
            return (
              <button key={story.id} type="button" className={`story-button story-${story.tone}${viewed ? ' is-viewed' : ''}`}
                onClick={() => openStory(story.id)} aria-label={`${story.title}${viewed ? ', просмотрено' : ''}`}>
                <span className="story-preview" aria-hidden><span><Icon size={28} /></span></span>
                <span className="story-label">{story.title}</span>
              </button>
            );
          })}
        </div>
      </section>

      {selected && (
        <Modal title={selected.title} onClose={() => setSelectedId(null)}
          footer={<div className="flex w-full flex-wrap gap-2 sm:justify-end">
            <Button variant="secondary" onClick={() => setSelectedId(null)}>Закрыть</Button>
            <Button onClick={() => runAction(selected.action)}>{selected.actionLabel}</Button>
          </div>}>
          <div className="story-modal-copy">
            {selected.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
          </div>
        </Modal>
      )}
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
    <Card className="overview-card">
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
                <CategoryIcon category={item.category} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-ink">{CATEGORIES[item.category].label}</span>
                  <span className="block text-[13px] text-ink-2">{formatPercent(item.percent)} расходов</span>
                </span>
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
    <Card className="overview-card">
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
