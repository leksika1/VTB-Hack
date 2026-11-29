import { useMemo } from 'react';
import { PaidPaymentsList } from '../components/payments/PaidPaymentsList';
import { MonthSwitcher } from '../components/ui/Misc';
import { OtherBankPurchases, PersonalCardPurchases } from '../components/account/PersonalPurchases';
import { Button } from '../components/ui/Button';
import { Card, PageHeader, SectionHeader } from '../components/ui/Card';
import { Bank, Calendar, Download, Plus } from '../components/ui/icons';
import { useDataStore } from '../store/dataStore';
import { useUIStore } from '../store/uiStore';

export function RecordsPage() {
  const openModal = useUIStore((s) => s.openModal);
  const monthKey = useUIStore((s) => s.monthKey);
  const payments = useDataStore((state) => state.payments);
  const expenses = useDataStore((state) => state.expenses);
  const paidRows = useMemo(() => expenses
    .filter((expense) => expense.paymentId && expense.date.startsWith(monthKey))
    .flatMap((expense) => {
      const payment = payments.find((item) => item.id === expense.paymentId);
      return payment ? [{ payment, expense }] : [];
    })
    .sort((a, b) => b.expense.date.localeCompare(a.expense.date) || b.expense.createdAt - a.expense.createdAt),
  [expenses, monthKey, payments]);

  return (
    <>
      <PageHeader title="Записи"><MonthSwitcher /></PageHeader>
      <div className="mx-auto max-w-4xl space-y-5">
        <Card className="p-5">
          <SectionHeader title="Добавить запись" />
          <div className="records-actions grid grid-cols-2 gap-2">
            <Button icon={<Plus size={20} />} className="records-action min-w-0" aria-label="Добавить покупку" title="Добавить покупку"
              onClick={() => openModal({ type: 'expenseForm' })}>Покупка</Button>
            <Button variant="secondary" icon={<Calendar size={20} />} className="records-action min-w-0" aria-label="Добавить платёж" title="Добавить платёж"
              onClick={() => openModal({ type: 'paymentForm' })}>Платёж</Button>
            <Button variant="secondary" icon={<Download size={20} />} className="records-action min-w-0" aria-label="Импортировать покупки из CSV" title="Импортировать покупки из CSV"
              onClick={() => document.getElementById('records-csv-import')?.click()}>Импорт CSV</Button>
            <Button variant="secondary" icon={<Bank size={20} />} className="records-action min-w-0" aria-label="Покупки по карте ВТБ" title="Покупки по карте ВТБ"
              onClick={() => document.getElementById('records-card-purchases')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
              Карта ВТБ
            </Button>
          </div>
        </Card>
        <div id="records-card-purchases"><PersonalCardPurchases key={monthKey} /></div>
        <OtherBankPurchases />
        <Card className="p-5">
          <SectionHeader title="Оплаченные платежи" subtitle="Платежи, записанные в выбранном месяце" />
          {paidRows.length ? <PaidPaymentsList rows={paidRows} />
            : <p className="text-ink-2">В этом месяце оплаченных платежей пока нет.</p>}
        </Card>
      </div>
    </>
  );
}
