import { useState, type FormEvent } from 'react';
import { CheckboxField, Option, Select } from '@admiral-ds/react-ui';
import { contributeToAccount, createAutoTopup } from '../../api/client';
import { useAsyncAction, useRequestId } from '../../hooks/useAsyncAction';
import { useUIStore } from '../../store/uiStore';
import { amountToInput, formatCurrency, parseAmount, validateAmount } from '../../utils/currency';
import { Button } from '../ui/Button';
import { AmountField, FormError } from '../ui/Field';
import { ChoiceChip } from '../ui/ChoiceChip';
import { Deposit } from '../ui/icons';
import { Modal } from '../ui/Modal';

export function AccountContributionModal({ amount }: { amount?: number }) {
  const close = useUIStore((s) => s.closeModal);
  const toast = useUIStore((s) => s.addToast);
  const request = useAsyncAction(contributeToAccount);
  const autoRequest = useAsyncAction(createAutoTopup);
  const requestId = useRequestId();
  const [input, setInput] = useState(amountToInput(amount));
  const [submitted, setSubmitted] = useState(false);
  const [automatic, setAutomatic] = useState(false);
  const [frequency, setFrequency] = useState<'weekly' | 'monthly'>('monthly');
  const [dayOfWeek, setDayOfWeek] = useState('1');
  const [dayOfMonth, setDayOfMonth] = useState('1');
  const [lastDay, setLastDay] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    const value = parseAmount(input);
    if (value === null || validateAmount(input)) return;
    const result = automatic
      ? await autoRequest.run({
          amount: value,
          frequency,
          dayOfWeek: frequency === 'weekly' ? Number(dayOfWeek) : null,
          dayOfMonth: frequency === 'monthly' && !lastDay ? Number(dayOfMonth) : null,
          lastDay: frequency === 'monthly' && lastDay,
        })
      : await request.run(value, requestId);
    if (result.ok) {
      close();
      toast(automatic
        ? `Автопополнение на ${formatCurrency(value)} настроено`
        : `Общий счёт пополнен на ${formatCurrency(result.value.amount)}`);
    }
  };

  return (
    <Modal title="Пополнить общий счёт" onClose={close}
      description="Сумма запишется в семейный бюджет. В прототипе деньги с карты не списываются."
      footer={<Button type="submit" form="account-contribution" loading={request.pending || autoRequest.pending} fullWidth>
        {automatic ? 'Настроить автопополнение' : 'Записать пополнение'}
      </Button>}>
      <form id="account-contribution" className="space-y-4" onSubmit={submit} noValidate>
        <div className="flex items-center gap-3 rounded-control bg-surface-muted p-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-ink">
            <Deposit />
          </span>
          <div>
            <p className="text-xs text-ink-2">Куда</p>
            <p className="font-medium">Общий счёт</p>
          </div>
        </div>
        <AmountField label="Сумма" value={input} data-autofocus emphasis
          onChange={(event) => setInput(event.target.value)}
          error={submitted ? validateAmount(input) : null} />
        <CheckboxField checked={automatic} onChange={(event) => setAutomatic(event.target.checked)}>
          Пополнять автоматически
        </CheckboxField>
        {automatic && (
          <section className="space-y-3 rounded-control border border-line p-3" aria-label="Расписание автопополнения">
            <p className="font-medium text-ink">Расписание</p>
            <div className="flex flex-wrap gap-2">
              <ChoiceChip selected={frequency === 'monthly'} onClick={() => setFrequency('monthly')}>Ежемесячно</ChoiceChip>
              <ChoiceChip selected={frequency === 'weekly'} onClick={() => setFrequency('weekly')}>Еженедельно</ChoiceChip>
            </div>
            {frequency === 'weekly' ? (
              <div className="text-sm text-ink-2">
                <span id="auto-topup-weekday-label">День недели</span>
                <Select className="mt-1 w-full" value={dayOfWeek} aria-labelledby="auto-topup-weekday-label"
                  onChange={(event) => setDayOfWeek(event.target.value)}>
                  {WEEKDAYS.map((name, index) => <Option key={name} value={String(index + 1)}>{name}</Option>)}
                </Select>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  <ChoiceChip selected={!lastDay} onClick={() => setLastDay(false)}>В выбранный день</ChoiceChip>
                  <ChoiceChip selected={lastDay} onClick={() => setLastDay(true)}>В последний день</ChoiceChip>
                </div>
                {!lastDay && <div className="text-sm text-ink-2">
                  <span id="auto-topup-monthday-label">День месяца</span>
                  <Select className="mt-1 w-full" value={dayOfMonth} aria-labelledby="auto-topup-monthday-label"
                    onChange={(event) => setDayOfMonth(event.target.value)}>
                    {Array.from({ length: 28 }, (_, index) => index + 1).map((day) =>
                      <Option key={day} value={String(day)}>{day}</Option>)}
                  </Select>
                </div>}
              </>
            )}
          </section>
        )}
        {(request.error || autoRequest.error) && <FormError>{request.error || autoRequest.error}</FormError>}
      </form>
    </Modal>
  );
}

const WEEKDAYS = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];
