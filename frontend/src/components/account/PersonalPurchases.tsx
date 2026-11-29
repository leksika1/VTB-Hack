import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { CheckboxField, T } from '@admiral-ds/react-ui';
import {
  confirmPersonalPurchases,
  dismissPersonalPurchase,
  discardPersonalPurchases,
  errorMessage,
  previewCardPurchases,
  previewPersonalPurchases,
  type PurchaseImport,
} from '../../api/client';
import { useAsyncAction } from '../../hooks/useAsyncAction';
import { useUIStore } from '../../store/uiStore';
import { CATEGORIES } from '../../utils/categories';
import { formatCurrency } from '../../utils/currency';
import { formatDateShort, toMonthKey } from '../../utils/date';
import { Button } from '../ui/Button';
import { FormError } from '../ui/Field';
import { Card, SectionHeader } from '../ui/Card';
import { ChoiceChip } from '../ui/ChoiceChip';
import { Disclosure } from '../ui/Disclosure';

const MAX_CSV_BYTES = 2_000_000;
const CSV_MIME_TYPES = new Set(['text/csv', 'text/plain', 'application/vnd.ms-excel']);

type SuggestedPurchase = PurchaseImport['rows'][number] & {
  dismissed?: boolean;
  viewCount?: number;
  lastViewedOn?: string | null;
};

const TOP_MIN_AMOUNT = 500;
const OBVIOUS_PERSONAL = /коф|бургер|метро|такси|яндекс\s*go/i;

function rankCardRows(batch: PurchaseImport): { top: SuggestedPurchase[]; rest: SuggestedPurchase[] } {
  const rows = (batch.rows as SuggestedPurchase[]).filter((row) =>
    !row.duplicate && !row.error && !row.expenseId && !row.dismissed);
  const top = rows
    .filter((row) => (row.amount ?? 0) >= TOP_MIN_AMOUNT && !OBVIOUS_PERSONAL.test(row.description))
    .sort((a, b) => {
      const familyA = a.suggestedCategory === 'other' ? 1 : 2;
      const familyB = b.suggestedCategory === 'other' ? 1 : 2;
      return (b.amount ?? 0) * familyB - (a.amount ?? 0) * familyA;
    })
    .slice(0, 3);
  const topIds = new Set(top.map((row) => row.id));
  return { top, rest: rows.filter((row) => !topIds.has(row.id)) };
}

function ImportPreview({ batch, selected, setSelected, split, setSplit, busy, onSave, emptyMessage = 'Новых покупок по карте нет' }: {
  batch: PurchaseImport;
  selected: string[];
  setSelected: (ids: string[]) => void;
  split: boolean;
  setSplit: (split: boolean) => void;
  busy: boolean;
  onSave: () => void;
  emptyMessage?: string;
}) {
  const rows = batch.rows.filter((row) => !row.duplicate && !row.error && !row.expenseId);
  const availableIds = rows.map((row) => row.id);
  const allSelected = availableIds.length > 0 && availableIds.every((id) => selected.includes(id));

  if (!rows.length) return <p className="py-2 text-ink-2">{emptyMessage}</p>;

  return (
    <div className="space-y-4">
      <Button size="sm" variant="secondary" disabled={busy}
        onClick={() => setSelected(allSelected ? [] : availableIds)}>
        {allSelected ? 'Снять выбор' : 'Выбрать все'}
      </Button>
      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-3 rounded-control bg-surface-muted p-3">
            <CheckboxField disabled={busy} checked={selected.includes(row.id)}
              onChange={(event) => setSelected(event.target.checked
                ? [...selected, row.id]
                : selected.filter((id) => id !== row.id))}>
              <T as="span" font="Body/Body 2 Short" className="wrap-anywhere">
                {row.description || 'Операция по карте'}
              </T>
            </CheckboxField>
            <span className="shrink-0 text-right text-sm font-medium tabular">
              {row.amount !== null && formatCurrency(row.amount)}
            </span>
            <div className="col-start-1 ml-8 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-2">
              {row.date && <time dateTime={row.date}>{formatDateShort(row.date)}</time>}
              <span>{CATEGORIES[row.suggestedCategory].label}</span>
            </div>
          </li>
        ))}
      </ul>
      <div>
        <p className="mb-2 text-sm font-medium text-ink">Как учесть покупки</p>
        <div className="flex flex-wrap gap-2">
          <ChoiceChip selected={split} disabled={busy} onClick={() => setSplit(true)}>Поделить с семьёй поровну</ChoiceChip>
          <ChoiceChip selected={!split} disabled={busy} onClick={() => setSplit(false)}>Без деления</ChoiceChip>
        </div>
        <p className="mt-2 text-sm text-ink-2">Личная оплата уменьшит вашу долю к пополнению.</p>
      </div>
      <Button onClick={onSave} disabled={!selected.length} loading={busy}>{`Добавить выбранные (${selected.length})`}</Button>
    </div>
  );
}

export function PersonalCardPurchases() {
  const month = useUIStore((state) => state.monthKey);
  const toast = useUIStore((state) => state.addToast);
  const openModal = useUIStore((state) => state.openModal);
  const confirm = useAsyncAction(confirmPersonalPurchases);
  const hide = useAsyncAction(dismissPersonalPurchase);
  const [batch, setBatch] = useState<PurchaseImport | null>(null);
  const [loading, setLoading] = useState(() => month <= toMonthKey());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let current = true;
    if (month > toMonthKey()) {
      return () => { current = false; };
    }
    previewCardPurchases(month, crypto.randomUUID()).then(
      (value) => { if (current) setBatch(value); },
      (error: unknown) => { if (current) setLoadError(errorMessage(error)); },
    ).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [month, refreshKey]);

  const suggestions = useMemo(() => batch ? rankCardRows(batch) : { top: [], rest: [] }, [batch]);

  const reload = () => {
    setBatch(null);
    setLoadError(null);
    setLoading(true);
    setRefreshKey((value) => value + 1);
  };

  const addToBudget = async (row: SuggestedPurchase) => {
    if (!batch) return;
    const result = await confirm.run(batch, [row.id], true);
    if (!result.ok) return;
    toast(`«${row.description || 'Покупка'}» добавлена в общий бюджет`);
    reload();
  };

  const makePayment = (row: SuggestedPurchase) => {
    openModal({
      type: 'paymentForm',
      prefill: {
        title: row.description || 'Платёж',
        amount: row.amount ?? undefined,
        category: row.suggestedCategory,
        dueDate: row.date ?? undefined,
      },
    });
  };

  const dismiss = async (row: SuggestedPurchase) => {
    if (!batch) return;
    const result = await hide.run(batch.id, row.id);
    if (!result.ok) return;
    setBatch(result.value);
    toast('Предложение скрыто');
  };

  const busy = confirm.pending || hide.pending || loading;

  return (
    <Card className="min-w-0 p-5">
      <SectionHeader title="Мои покупки по карте ВТБ" subtitle="Видны только вам, пока вы их не добавите" />
      {loading && !batch && <p className="py-2 text-ink-2" role="status">Загружаем покупки…</p>}
      {!loading && !batch && !loadError && <p className="py-2 text-ink-2">Новых покупок по карте нет</p>}
      {batch && suggestions.top.length > 0 && <div className="space-y-3">
        <p className="text-sm text-ink-2">Сначала показываем крупные покупки, похожие на общие семейные траты.</p>
        <ul className="space-y-3">
          {suggestions.top.map((row) => <CardSuggestion key={row.id} row={row} busy={busy}
            onBudget={() => addToBudget(row)} onPayment={() => makePayment(row)} onDismiss={() => dismiss(row)} />)}
        </ul>
        {suggestions.rest.length > 0 && <Disclosure title={`Ещё ${suggestions.rest.length} покупок`}>
          <ul className="space-y-3 pt-2">
            {suggestions.rest.map((row) => <CardSuggestion key={row.id} row={row} busy={busy}
              onBudget={() => addToBudget(row)} onPayment={() => makePayment(row)} onDismiss={() => dismiss(row)} />)}
          </ul>
        </Disclosure>}
      </div>}
      {batch && suggestions.top.length === 0 && suggestions.rest.length > 0 && <Disclosure title={`Ещё ${suggestions.rest.length} покупок`}>
        <ul className="space-y-3 pt-2">
          {suggestions.rest.map((row) => <CardSuggestion key={row.id} row={row} busy={busy}
            onBudget={() => addToBudget(row)} onPayment={() => makePayment(row)} onDismiss={() => dismiss(row)} />)}
        </ul>
      </Disclosure>}
      {batch && suggestions.top.length === 0 && suggestions.rest.length === 0
        && <p className="py-2 text-ink-2">Новых покупок по карте нет</p>}
      {(loadError || confirm.error || hide.error) && <FormError>{loadError || confirm.error || hide.error}</FormError>}
    </Card>
  );
}

function CardSuggestion({ row, busy, onBudget, onPayment, onDismiss }: {
  row: SuggestedPurchase;
  busy: boolean;
  onBudget: () => void;
  onPayment: () => void;
  onDismiss: () => void;
}) {
  return <li className="rounded-control border border-line bg-surface-muted p-3">
    <div className="flex min-w-0 items-start justify-between gap-3">
      <div className="min-w-0">
        <T as="p" font="Subtitle/Subtitle 2" className="wrap-anywhere text-ink">{row.description || 'Операция по карте'}</T>
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm text-ink-2">
          {row.date && <time dateTime={row.date}>{formatDateShort(row.date)}</time>}
          <span>{CATEGORIES[row.suggestedCategory].label}</span>
        </div>
      </div>
      <strong className="shrink-0 tabular text-ink">{row.amount !== null && formatCurrency(row.amount)}</strong>
    </div>
    <div className="mt-3 flex flex-wrap gap-2">
      <Button size="sm" disabled={busy} onClick={onBudget}>В общий бюджет</Button>
      <Button size="sm" variant="secondary" disabled={busy} onClick={onPayment}>Сделать платежом</Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={onDismiss}>Скрыть</Button>
    </div>
  </li>;
}

export function OtherBankPurchases() {
  const toast = useUIStore((state) => state.addToast);
  const preview = useAsyncAction(previewPersonalPurchases);
  const confirm = useAsyncAction(confirmPersonalPurchases);
  const [batch, setBatch] = useState<PurchaseImport | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [split, setSplit] = useState(true);
  const fileInput = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [fileError, setFileError] = useState('');
  const busy = preview.pending || confirm.pending;

  const readFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || busy || batch) return;
    setFileName(file.name);
    setFileError('');
    if (!file.name.toLowerCase().endsWith('.csv') || (file.type && !CSV_MIME_TYPES.has(file.type.toLowerCase()))) {
      setFileError('Выберите файл в формате CSV');
      return;
    }
    if (file.size > MAX_CSV_BYTES) {
      setFileError('Выберите CSV-файл размером до 2 МБ');
      return;
    }
    try {
      const result = await preview.run(file.name, await file.text());
      if (result.ok) setBatch(result.value);
    } catch {
      setFileError('Не удалось прочитать файл');
    }
  };

  const save = async () => {
    if (!batch || !selected.length) return;
    const result = await confirm.run(batch, selected, split);
    if (!result.ok) return;
    setBatch(null);
    setSelected([]);
    setFileName('');
    toast(`Расходов добавлено: ${result.value}`);
  };

  const cancel = () => {
    if (!batch) return;
    void discardPersonalPurchases(batch.id).catch(() => {});
    setBatch(null);
    setSelected([]);
    setFileName('');
  };

  return (
    <Card className="min-w-0 p-5">
      <SectionHeader title="Операции из другого банка"
        subtitle="Загрузите CSV с колонками «Дата», «Сумма», «Описание» и, если есть, MCC. Траты должны быть с минусом." />
      {!batch && (
        <div className="text-sm">
          <input id="records-csv-import" ref={fileInput} type="file" accept=".csv,text/csv,text/plain,application/vnd.ms-excel" disabled={busy} hidden onChange={readFile} />
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => fileInput.current?.click()}>Выбрать файл</Button>
            <span role="status" className="min-w-0 wrap-anywhere text-ink-2">{fileName || 'Файл не выбран'}</span>
          </div>
        </div>
      )}
      {batch && <ImportPreview batch={batch} selected={selected} setSelected={setSelected}
        split={split} setSplit={setSplit} busy={busy} onSave={save} emptyMessage="В выписке нет новых покупок" />}
      {(fileError || preview.error || confirm.error) && <FormError>{fileError || preview.error || confirm.error}</FormError>}
      {batch && <Button className="mt-3" variant="ghost" disabled={busy} onClick={cancel}>Отменить импорт</Button>}
    </Card>
  );
}
