import { useCallback, useEffect, useState } from 'react';
import { listGoalContributions, type GoalContribution } from '../../api/client';
import { useDataStore } from '../../store/dataStore';
import { useFamilyStore } from '../../store/familyStore';
import { useUIStore } from '../../store/uiStore';
import { formatCurrency } from '../../utils/currency';
import { formatDateShort, formatMonthIn } from '../../utils/date';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { ProgressBar } from '../ui/ProgressBar';

export function GoalDetailsModal({ goalId, onClose }: { goalId: string; onClose: () => void }) {
  const goal = useDataStore((state) => state.goals.find((item) => item.id === goalId));
  const family = useFamilyStore((state) => state.family);
  const openModal = useUIStore((state) => state.openModal);
  const [contributions, setContributions] = useState<GoalContribution[] | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyVersion, setHistoryVersion] = useState(0);

  const loadHistory = useCallback(() => {
    let active = true;
    void listGoalContributions(goalId)
      .then((items) => {
        if (active) setContributions(items);
      })
      .catch(() => {
        if (active) setHistoryError('Не удалось загрузить историю взносов.');
      });
    return () => { active = false; };
  }, [goalId]);

  useEffect(() => loadHistory(), [historyVersion, loadHistory]);

  if (!goal) {
    return (
      <Modal title="Цель не найдена" onClose={onClose}>
        <p className="text-ink-2">Возможно, её уже удалили.</p>
      </Modal>
    );
  }

  const openContribution = () => {
    onClose();
    openModal({ type: 'goalContribution', goalId });
  };
  const openEdit = () => {
    onClose();
    openModal({ type: 'goalForm', goalId });
  };
  const retryHistory = () => {
    setContributions(null);
    setHistoryError(null);
    setHistoryVersion((value) => value + 1);
  };
  const pace = goal.monthlyNeeded !== null
    ? `${formatCurrency(goal.monthlyNeeded)} в месяц`
    : goal.etaMonth
      ? `Ориентировочно ${formatMonthIn(goal.etaMonth)}`
      : 'Появится после первых взносов';

  return (
    <Modal
      title={goal.title}
      description="Общая цель семьи"
      onClose={onClose}
      footer={
        <div className="flex w-full gap-3">
          <Button variant="secondary" size="lg" className="flex-1" onClick={openEdit}>Изменить</Button>
          <Button size="lg" className="flex-1" onClick={openContribution}>Пополнить</Button>
        </div>
      }
    >
      <div className="goal-details">
        <div className="goal-details-total">
          <p className="text-sm text-ink-2">Собрано</p>
          <p className="tabular text-xl font-semibold text-ink">
            {formatCurrency(goal.saved)} <span className="text-base font-normal text-ink-2">из {formatCurrency(goal.target)}</span>
          </p>
          <div className="mt-3">
            <ProgressBar value={goal.saved} max={goal.target} label={`${goal.title}: накоплено ${goal.percent}%`} />
          </div>
          <p className="mt-2 text-sm tabular text-ink-2">{goal.percent}% · осталось {formatCurrency(goal.left)}</p>
        </div>

        <dl className="goal-details-facts">
          <div>
            <dt>Срок</dt>
            <dd>{goal.deadline ? formatDateShort(goal.deadline) : 'Не указан'}</dd>
          </div>
          <div>
            <dt>Сколько откладывать</dt>
            <dd>{pace}</dd>
          </div>
        </dl>

        <section aria-labelledby="goal-history-title">
          <h3 id="goal-history-title" className="goal-details-heading">История взносов</h3>
          {contributions === null && !historyError && (
            <div className="space-y-2" aria-label="Загрузка истории взносов">
              <div className="h-12 animate-pulse rounded-control bg-surface-muted" />
              <div className="h-12 animate-pulse rounded-control bg-surface-muted" />
            </div>
          )}
          {historyError && (
            <div role="alert" className="rounded-control bg-danger-soft p-3 text-sm text-danger">
              <p>{historyError}</p>
              <Button className="mt-2" size="sm" variant="secondary" onClick={retryHistory}>
                Повторить
              </Button>
            </div>
          )}
          {contributions?.length === 0 && (
            <p className="rounded-control bg-surface-muted p-4 text-sm text-ink-2">Взносов пока нет. Можно начать с любой суммы.</p>
          )}
          {contributions && contributions.length > 0 && (
            <ul className="goal-history-list">
              {contributions.map((item) => (
                <li key={item.id}>
                  <div className="min-w-0">
                    <p className="truncate font-medium text-ink">
                      {family?.members.find((member) => member.id === item.memberId)?.name ?? 'Участник семьи'}
                    </p>
                    <p className="text-sm text-ink-2">{formatDateShort(item.date)}</p>
                  </div>
                  <p className="tabular font-medium text-success">+{formatCurrency(item.amount)}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Modal>
  );
}
