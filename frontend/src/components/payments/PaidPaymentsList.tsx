import { T } from '@admiral-ds/react-ui';
import type { Expense, Payment } from '../../types';
import { useFamilyStore } from '../../store/familyStore';
import { useUIStore } from '../../store/uiStore';
import { formatCurrency } from '../../utils/currency';
import { formatDateShort } from '../../utils/date';
import { Badge, CategoryIcon } from '../ui/Misc';
import { paymentMethodLabel } from './paymentLabels';

export interface PaidPaymentRow {
  payment: Payment;
  expense: Expense;
}

export function PaidPaymentsList({ rows }: { rows: PaidPaymentRow[] }) {
  const members = useFamilyStore((state) => state.family?.members ?? []);
  const openModal = useUIStore((state) => state.openModal);

  return <ul className="divide-y divide-line">
    {rows.map(({ payment, expense }) => {
      const payerId = expense.paidBy ?? expense.authorId;
      const payer = members.find((member) => member.id === payerId)?.name ?? expense.authorName ?? 'Участник';
      const open = () => openModal({ type: 'paymentDetails', paymentId: payment.id });
      return <li key={payment.id}>
        <button type="button" onClick={open}
          className="grid min-h-16 w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-control px-1 py-3 text-left outline-none hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-accent"
          aria-label={`Открыть оплаченный платёж «${payment.title}»`}>
          <CategoryIcon category={payment.category} />
          <span className="min-w-0">
            <T as="span" font="Subtitle/Subtitle 2" className="block wrap-anywhere text-ink">{payment.title}</T>
            <span className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-2">
              <time dateTime={expense.date}>{formatDateShort(expense.date)}</time>
              <Badge tone="accent">{paymentMethodLabel(payment)}</Badge>
              <span>Оплатил: {payer}</span>
            </span>
          </span>
          <strong className="tabular whitespace-nowrap text-ink">{formatCurrency(expense.amount)}</strong>
        </button>
      </li>;
    })}
  </ul>;
}
