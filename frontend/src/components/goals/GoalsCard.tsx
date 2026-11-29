import { useState } from 'react';
import { T } from '@admiral-ds/react-ui';
import { Plus } from '../ui/icons';
import type { Goal } from '../../types';
import { useDataStore } from '../../store/dataStore';
import { useUIStore } from '../../store/uiStore';
import { formatCurrency } from '../../utils/currency';
import { formatDateShort, formatMonthIn } from '../../utils/date';
import { Card, SectionHeader } from '../ui/Card';
import { Badge } from '../ui/Misc';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/Feedback';
import { EmptyIllustration } from '../ui/Illustrations';
import { ProgressBar } from '../ui/ProgressBar';
import { GoalDetailsModal } from './GoalDetailsModal';

/**
 * Family savings goals. Every active participant may create, change and contribute.
 * A contribution increases the savings progress and the shared account balance.
 */
export function GoalsCard() {
  const openModal = useUIStore((s) => s.openModal);
  const goals = useDataStore((s) => s.goals);
  const shown = goals.filter((g) => g.status !== 'archived');
  const archived = goals.length - shown.length;
  const [selectedGoalId, setSelectedGoalId] = useState<string | null>(null);

  return (
    <>
      <Card className="goals-card p-5">
        <SectionHeader
          title="Цели"
          subtitle="Взносы в цели пополняют общий счёт"
          action={
            <Button size="sm" variant="secondary" icon={<Plus size={16} />} onClick={() => openModal({ type: 'goalForm' })}>
              Новая цель
            </Button>
          }
        />
        {shown.length > 0 ? (
          <ul className="goal-list">
            {shown.map((g) => (
              <GoalRow key={g.id} goal={g} onDetails={() => setSelectedGoalId(g.id)} />
            ))}
          </ul>
        ) : (
          <EmptyState
            compact
            icon={<EmptyIllustration kind="goal" />}
            title="Целей пока нет"
            description="Отпуск, ремонт, велосипед — откладывайте всей семьёй и смотрите, успеваете ли к сроку"
            action={<Button variant="secondary" onClick={() => openModal({ type: 'goalForm' })}>Создать цель</Button>}
          />
        )}
        {archived > 0 && <p className="text-[13px] text-ink-3 mt-3">В архиве: {archived}</p>}
      </Card>
      {selectedGoalId && <GoalDetailsModal goalId={selectedGoalId} onClose={() => setSelectedGoalId(null)} />}
    </>
  );
}

function GoalRow({ goal, onDetails }: { goal: Goal; onDetails: () => void }) {
  const openModal = useUIStore((s) => s.openModal);
  const achieved = goal.status === 'achieved';
  const pace = achieved
    ? null
    : goal.monthlyNeeded !== null
      ? `Чтобы успеть, откладывайте ${formatCurrency(goal.monthlyNeeded)} в месяц`
      : goal.etaMonth
        ? `В таком темпе накопите ${formatMonthIn(goal.etaMonth)}`
        : null;

  return (
    <li className="goal-row relative py-3.5 first:pt-1 last:pb-1">
      <button type="button" className="goal-row-hit" onClick={onDetails}
        aria-label={`Подробнее о цели «${goal.title}»`} />
      <div className="relative z-[1] flex items-start justify-between gap-3 pointer-events-none">
        <div className="min-w-0">
          <T
            as="p"
            font="Subtitle/Subtitle 2"
            className="font-medium text-ink text-left break-words"
          >
            {goal.title}
          </T>
          <p className="text-sm text-ink-2 tabular">
            {formatCurrency(goal.saved)} из {formatCurrency(goal.target)}
            {goal.deadline && ` к ${formatDateShort(goal.deadline)}`}
          </p>
        </div>
        {achieved ? (
          <Badge tone="success">Накоплено</Badge>
        ) : (
          <Button className="pointer-events-auto" size="sm" variant="secondary"
            onClick={() => openModal({ type: 'goalContribution', goalId: goal.id })}>
            Отложить
          </Button>
        )}
      </div>
      <div className="relative z-[1] mt-2.5 pointer-events-none">
        <ProgressBar size="sm" value={goal.saved} max={goal.target} label={`${goal.title}: накоплено ${goal.percent}%`} />
      </div>
      {pace && <p className="relative z-[1] text-[13px] text-ink-2 mt-1.5 pointer-events-none">{pace}</p>}
    </li>
  );
}
