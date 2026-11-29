import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { T } from '@admiral-ds/react-ui';
import type { AccountMemberSummary, AccountSummary } from '../../types';
import { useMonthChanged } from '../../hooks/useMonthChanged';
import { useMonthSummary } from '../../hooks/useMonthSummary';
import { useAccountSummary } from '../../hooks/useServerData';
import { useDataStore } from '../../store/dataStore';
import { useFamilyStore } from '../../store/familyStore';
import { useUIStore } from '../../store/uiStore';
import { formatBalance, formatCurrency, formatSigned } from '../../utils/currency';
import { formatDateShort, formatMonthGenitive, formatMonthLower, toMonthKey } from '../../utils/date';
import { MONTH_CHANGE_MS } from '../../utils/motion';
import { AmountRow, Avatar } from '../ui/Misc';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { Disclosure } from '../ui/Disclosure';
import { Calendar, Plus, Receipt, Refresh } from '../ui/icons';
import { ProgressBar } from '../ui/ProgressBar';
import { GoalDetailsModal } from '../goals/GoalDetailsModal';

export function FamilyAccountCard() {
  const month = useUIStore((s) => s.monthKey);
  const monthIn = useMonthChanged() ? 'animate-month-in' : '';
  const setTab = useUIStore((s) => s.setTab);
  const openModal = useUIStore((s) => s.openModal);
  const currentUserId = useFamilyStore((s) => s.currentUserId);
  const goal = useDataStore((s) => s.goals.find((item) => item.status !== 'archived'));
  const monthSummary = useMonthSummary(month);
  const account = useAccountSummary(month);
  const [amountsVisible, setAmountsVisible] = useState(true);
  const [selectedGoalId, setSelectedGoalId] = useState<string | null>(null);
  const own = currentUserId ? account.data?.members.find((member) => member.memberId === currentUserId) : undefined;
  const due = own?.due ?? 0;
  const canTopUp = month === toMonthKey();
  const accountContext = canTopUp ? null : `На конец ${formatMonthGenitive(month)}`;
  const heroRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const naturalHeight = useRef(0);
  const resizeAnimation = useRef<Animation | null>(null);

  useLayoutEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    const observer = new ResizeObserver(() => {
      naturalHeight.current = content.getBoundingClientRect().height;
    });
    observer.observe(content);
    return () => {
      observer.disconnect();
      resizeAnimation.current?.cancel();
    };
  }, []);

  useLayoutEffect(() => {
    const hero = heroRef.current;
    const content = contentRef.current;
    if (!hero || !content) return;

    const from = resizeAnimation.current?.playState === 'running'
      ? hero.getBoundingClientRect().height
      : naturalHeight.current;
    const to = content.getBoundingClientRect().height;
    naturalHeight.current = to;
    resizeAnimation.current?.cancel();
    if (!from || Math.abs(from - to) < 0.5 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    resizeAnimation.current = hero.animate({ height: [`${from}px`, `${to}px`] }, {
      duration: MONTH_CHANGE_MS,
      easing: getComputedStyle(hero).getPropertyValue('--ease-in-out').trim(),
    });
  }, [month]);

  const topUp = () => {
    if (due > 0) {
      openModal({ type: 'accountContribution', amount: own?.topUpSuggestion ?? due });
      return;
    }
    openModal({ type: 'accountContribution' });
  };

  return (
    <>
      <section className="account-card" aria-label="Общий счёт и быстрые действия">
        <Card as="div" tone="brand" className="account-hero overflow-clip">
          <AccountHeroArt />
          <button type="button"
            aria-label={amountsVisible ? 'Скрыть суммы счёта' : 'Показать суммы счёта'}
            className="account-visibility"
            onClick={() => setAmountsVisible((visible) => !visible)}>
            <VisibilityIcon hidden={!amountsVisible} />
          </button>
        <section ref={heroRef} aria-labelledby="family-account-title"
          aria-busy={account.loading || undefined}>
          <div ref={contentRef} className="account-hero-content">
            <T as="h2" id="family-account-title" font="Body/Body 2 Short" color="Special/Static White" className="account-eyebrow">
              Общий счёт
            </T>
            {accountContext && <p className="account-context">{accountContext}</p>}

          {!account.data && account.loading && <AccountHeroSkeleton />}

          {!account.data && account.error && (
            <div role="alert" className="flex min-h-48 flex-col items-center justify-center text-center">
              <p className="font-semibold">Не удалось загрузить общий счёт</p>
              <p className="mt-1 max-w-sm text-sm text-ink-2">{account.error}</p>
              <Button className="mt-4" variant="inverse" size="sm" icon={<Refresh size={16} />}
                loading={account.loading} onClick={account.refetch}>Повторить</Button>
            </div>
          )}

          {account.data && (
            <>
              <div className="mt-4 flex items-center gap-2">
                <p key={month} className={`balance-number account-balance ${monthIn}`}>
                  <BalanceAmount amount={account.data.balance} visible={amountsVisible} />
                </p>
              </div>
              <dl key={month} className={`account-metrics ${monthIn}`}>
                <div>
                  <dt>Можно потратить</dt>
                  <dd><ConcealedAmount visible={amountsVisible}>{formatBalance(account.data.afterPlanned)}</ConcealedAmount></dd>
                </div>
                <div>
                  <dt>Запланированные платежи</dt>
                  <dd><ConcealedAmount visible={amountsVisible}>{formatCurrency(account.data.planned)}</ConcealedAmount></dd>
                </div>
                <div>
                  <dt>Необходимо внести</dt>
                  <dd className={due > 0 ? 'attention' : undefined}>
                    <ConcealedAmount visible={amountsVisible}>{formatCurrency(due)}</ConcealedAmount>
                  </dd>
                </div>
              </dl>
              {account.error && (
                <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-ink-2">
                  <span>Не удалось обновить данные.</span>
                  <Button variant="inverse" size="sm" loading={account.loading} onClick={account.refetch}>Повторить</Button>
                </div>
              )}
            </>
          )}
          </div>
        </section>
        </Card>

        {account.data && (
          <div className="account-insights" aria-label="Главное за месяц">
            {goal && (
              <article className="account-insight account-insight-goal relative">
                <button type="button" className="account-insight-hit"
                  aria-label={`Подробнее о цели «${goal.title}»`} onClick={() => setSelectedGoalId(goal.id)} />
                <p className="account-insight-content">Цель: {goal.title}</p>
                <strong className="account-insight-content tabular">{goal.percent}%</strong>
                <div className="account-insight-content">
                  <ProgressBar size="sm" value={goal.saved} max={goal.target}
                    label={`${goal.title}: накоплено ${goal.percent}%`} />
                </div>
                <button type="button" className="account-goal-add" aria-label="Пополнить цель"
                  onClick={() => openModal({ type: 'goalContribution', goalId: goal.id })}>
                  <Plus size={20} />
                </button>
              </article>
            )}
            <article className="account-insight">
              <p>Платежи до конца месяца</p>
              <strong className="tabular">{formatCurrency(monthSummary.reserved)}</strong>
            </article>
            <article className={`account-insight account-share-${own?.status ?? 'even'}`}>
              <p>Ваша доля</p>
              <strong className="tabular">
                {own?.status === 'owes'
                  ? `−${formatCurrency(due)} · нужно внести`
                  : own?.status === 'overpaid'
                    ? `+${formatCurrency(own.overpaid)} · переплата`
                    : 'Всё внесено'}
              </strong>
            </article>
          </div>
        )}

        <div className="account-actions" aria-label="Быстрые действия">
          <AccountAction icon={<Plus size={23} />} label="Добавить покупку" onClick={() => openModal({ type: 'expenseForm' })} />
          <AccountAction icon={<Calendar size={23} />} label="Добавить платёжку" onClick={() => openModal({ type: 'paymentForm' })} />
          <AccountAction icon={<Receipt size={23} />} label="Из покупок или выписки" onClick={() => setTab('records')} />
          {account.data && canTopUp && (
            <AccountAction icon={<Plus size={23} />} label={due > 0 ? 'Докинуть свою долю' : 'Пополнить общий счёт'} onClick={topUp} />
          )}
        </div>
      </section>
      {selectedGoalId && <GoalDetailsModal goalId={selectedGoalId} onClose={() => setSelectedGoalId(null)} />}
    </>
  );
}

function VisibilityIcon({ hidden }: { hidden: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden>
      <path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z"
        stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="12" cy="12" r="2.5" stroke="currentColor" strokeWidth="1.7" />
      {hidden && <path d="m4 4 16 16" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />}
    </svg>
  );
}

function AccountHeroArt() {
  return (
    <svg className="account-hero-art" viewBox="0 0 760 260" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <path d="M428-22c51 24 45 74 98 92 54 18 88-25 141-4 47 19 65 71 118 75"
        fill="none" stroke="currentColor" strokeWidth="2" opacity=".23" />
      <path d="M390 8c59 27 54 86 113 107 60 21 99-27 159-3 55 22 75 82 135 87"
        fill="none" stroke="currentColor" strokeWidth="18" opacity=".07" />
      <circle cx="628" cy="58" r="72" fill="none" stroke="currentColor" strokeWidth="2" opacity=".16" />
      <circle cx="628" cy="58" r="46" fill="none" stroke="currentColor" strokeWidth="12" opacity=".06" />
      <circle cx="694" cy="204" r="92" fill="none" stroke="currentColor" strokeWidth="2" opacity=".11" />
      <path d="M585 181c28-20 67-16 90 10s61 31 87 9" fill="none" stroke="currentColor" strokeWidth="2" opacity=".2" />
    </svg>
  );
}

function AccountAction({ icon, label, onClick }: { icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <button type="button" className="account-action" onClick={onClick}>
      <span className="account-action-icon" aria-hidden>{icon}</span>
      <span className="account-action-label">{label}</span>
    </button>
  );
}

function AccountHeroSkeleton() {
  return (
    <div className="animate-pulse" aria-label="Загрузка общего счёта">
      <div className="mt-5 h-12 w-52 max-w-full rounded-control bg-white/20" />
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
        <div className="h-14 rounded-2xl bg-white/15" />
        <div className="h-14 rounded-2xl bg-white/15" />
        <div className="col-span-2 h-14 rounded-2xl bg-white/15 sm:col-span-1" />
      </div>
    </div>
  );
}

function BalanceAmount({ amount, visible }: { amount: number; visible: boolean }) {
  const formatted = formatBalance(amount);
  const parts = formatted.match(/^(.*?)(,\d{2}\s*₽)$/);
  return (
    <ConcealedAmount visible={visible}>
      {parts ? <>{parts[1]}<span className="account-balance-cents">{parts[2]}</span></> : formatted}
    </ConcealedAmount>
  );
}

function ConcealedAmount({ visible, children }: { visible: boolean; children: ReactNode }) {
  return <>
    <span className={visible ? undefined : 'amount-concealed'} aria-hidden={!visible || undefined}>{children}</span>
    {!visible && <span className="sr-only">Сумма скрыта</span>}
  </>;
}

export function FamilyContributionsCard({ month, summary, detailed = false }: {
  month: string;
  summary?: AccountSummary;
  detailed?: boolean;
}) {
  if (summary) return <ContributionsCard month={month} summary={summary} detailed={detailed} />;
  return <RemoteContributionsCard month={month} detailed={detailed} />;
}

function RemoteContributionsCard({ month, detailed }: { month: string; detailed: boolean }) {
  const account = useAccountSummary(month);

  return (
    <ContributionsCard month={month} summary={account.data} detailed={detailed}
      loading={account.loading} error={account.error} onRetry={account.refetch} />
  );
}

function ContributionsCard({ month, summary, detailed, loading = false, error = null, onRetry }: {
  month: string;
  summary?: AccountSummary;
  detailed: boolean;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => Promise<void>;
}) {
  const family = useFamilyStore((s) => s.family);
  const currentUserId = useFamilyStore((s) => s.currentUserId);
  const setTab = useUIStore((s) => s.setTab);
  const [membersOpen, setMembersOpen] = useState(true);
  const [othersOpen, setOthersOpen] = useState(false);
  const currentMember = summary?.members.find((member) => member.memberId === currentUserId) ?? summary?.members[0];
  const otherMembers = summary?.members.filter((member) => member.memberId !== currentMember?.memberId) ?? [];

  const memberRow = (member: AccountMemberSummary, rowDetailed: boolean) => (
    <ContributionMemberRow key={member.memberId} member={member} detailed={rowDetailed}
      color={family?.members.find((item) => item.id === member.memberId)?.color}
      isCurrent={member.memberId === currentUserId}
      isOwner={family?.ownerId === member.memberId
        || family?.members.find((item) => item.id === member.memberId)?.isOwner === true} />
  );

  return (
    <Card className="contributions-card px-3 py-3 sm:px-4 sm:py-4">
      <Disclosure title={detailed ? 'Взносы участников' : `Взносы за ${formatMonthLower(month)}`}
        open={membersOpen} onOpenChange={setMembersOpen}
        className="contributions-disclosure select-none">
        {loading && !summary && <ContributionSkeleton />}
        {error && !summary && onRetry && (
          <InlineLoadError message={error} loading={loading} onRetry={onRetry} />
        )}
        {summary && (
          <>
            {detailed ? (
              <ul key={month} className="space-y-2 pt-1">
                {summary.members.map((member) => memberRow(member, true))}
              </ul>
            ) : (
              <div key={month} className="pt-1">
                {currentMember && <ul className="space-y-2">{memberRow(currentMember, false)}</ul>}
                {otherMembers.length > 0 && (
                  <Disclosure title={`Остальные участники (${otherMembers.length})`}
                    open={othersOpen} onOpenChange={setOthersOpen} className="contribution-others mt-2 select-none">
                    <ul className="space-y-2 pt-1">
                      {otherMembers.map((member) => memberRow(member, false))}
                    </ul>
                  </Disclosure>
                )}
                <Button className="mt-1 !px-0" size="sm" variant="ghost" onClick={() => setTab('analytics')}>
                  Подробнее в аналитике
                </Button>
              </div>
            )}
            <div className="mt-3 pt-2">
              <ContributionHistory summary={summary} />
            </div>
          </>
        )}
      </Disclosure>
    </Card>
  );
}

function ContributionMemberRow({ member, color, detailed, isCurrent, isOwner }: {
  member: AccountMemberSummary;
  color?: string;
  detailed: boolean;
  isCurrent: boolean;
  isOwner: boolean;
}) {
  const owes = member.status === 'owes';
  const overpaid = member.status === 'overpaid';
  const tone = owes ? 'text-danger' : overpaid ? 'text-success' : 'text-ink-2';
  const settlement = owes
    ? `Осталось ${formatCurrency(member.due)}`
    : overpaid
      ? `Переплатил ${formatCurrency(member.overpaid)}`
      : 'Расчёт закрыт';
  // Процент от своей доли (а не от всех взносов семьи): внесено на счёт + оплачено лично.
  const covered = member.share > 0
    ? `внёс ${formatPercent(Math.round(((member.contributed + member.paidPersonally) / member.share) * 100))} своей доли`
    : 'без доли в тратах';
  const coveredPercent = member.share > 0
    ? Math.max(0, Math.round(((member.contributed + member.paidPersonally) / member.share) * 100))
    : 0;
  const progress = Math.min(coveredPercent, 100);

  if (detailed) {
    return (
      <li className="rounded-control bg-surface-muted px-3 py-3">
        <div className="flex items-center gap-3">
          <Avatar user={{ name: member.name, color: color ?? 'var(--accent)' }} />
          <p className="min-w-0 flex-1 truncate font-medium">{member.name}</p>
          <p className={`shrink-0 text-right text-sm font-semibold tabular ${tone}`}>{settlement}</p>
        </div>
        <dl className="mt-3 grid grid-cols-1 gap-2 border-t border-line pt-3 text-sm min-[25rem]:grid-cols-3">
          <div>
            <dt className="text-ink-2">Доля</dt>
            <dd className="font-medium tabular">{formatCurrency(member.share)} ({formatPercent(member.sharePercent)})</dd>
          </div>
          <div>
            <dt className="text-ink-2">Внесено</dt>
            <dd className="font-medium tabular">{formatCurrency(member.contributed)}</dd>
          </div>
          <div>
            <dt className="text-ink-2">Оплачено лично</dt>
            <dd className="font-medium tabular">{formatCurrency(member.paidPersonally)}</dd>
          </div>
        </dl>
      </li>
    );
  }

  return (
    <li className="contribution-member">
      <div className="contribution-member-head">
        <Avatar user={{ name: member.name, color: color ?? 'var(--accent)' }} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-ink">
            {member.name}
            {(isCurrent || isOwner) && (
              <span className="font-normal text-ink-2"> · {[isCurrent && 'Вы', isOwner && 'Владелец'].filter(Boolean).join(', ')}</span>
            )}
          </p>
          <p className="text-sm text-ink-2">{covered}</p>
        </div>
        <p className={`contribution-result shrink-0 text-right text-sm font-semibold tabular ${tone}`}>
          {settlement}
        </p>
      </div>
      <div className="contribution-progress" role="progressbar" aria-label={`${member.name}: ${covered}`}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
        <span className={owes ? 'is-danger' : overpaid ? 'is-success' : ''} style={{ width: `${progress}%` }} />
      </div>
    </li>
  );
}

function ContributionHistory({ summary }: { summary: AccountSummary }) {
  const family = useFamilyStore((s) => s.family);
  return (
    <Disclosure title="Пополнения за месяц" className="select-none">
      {summary.contributions.length > 0 ? (
        <div className="pt-1">
          {summary.contributions.map((item) => (
            <AmountRow key={item.id}
              label={family?.members.find((member) => member.id === item.memberId)?.name ?? 'Участник'}
              value={formatSigned(item.amount)} hint={formatDateShort(item.date)} tone="success" />
          ))}
        </div>
      ) : <p className="pt-1 text-sm text-ink-2">Пополнений в этом месяце пока нет.</p>}
    </Disclosure>
  );
}

function ContributionSkeleton() {
  return (
    <div className="space-y-2 pt-2" aria-label="Загрузка взносов">
      <div className="h-14 animate-pulse rounded-control bg-surface" />
      <div className="h-14 animate-pulse rounded-control bg-surface" />
    </div>
  );
}

function InlineLoadError({ message, loading, onRetry }: {
  message: string;
  loading: boolean;
  onRetry: () => Promise<void>;
}) {
  return (
    <div role="alert" className="py-3 text-sm">
      <p className="text-danger">{message}</p>
      <Button className="mt-2" variant="secondary" size="sm" icon={<Refresh size={15} />}
        loading={loading} onClick={onRetry}>Повторить</Button>
    </div>
  );
}

const percentage = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
const formatPercent = (amount: number) => `${percentage.format(amount)}%`;
