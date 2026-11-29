import type { PaymentMethod } from '../types';
import { ApiError } from '../api/errors';
import type { DemoImport, DemoState } from './types';

/** Совместимость сохранённых демо-данных с прежним значением manual. */
export function normalizePaymentMethod(value: unknown, fallback: PaymentMethod = 'online'): PaymentMethod {
  if (value === 'manual') return 'online';
  if (value === 'autopay' || value === 'online' || value === 'transfer') return value;
  return fallback;
}

export function normalizeLegacyPaymentMethods(state: DemoState): void {
  for (const payment of state.payments) {
    payment.paymentMethod = normalizePaymentMethod(payment.paymentMethod);
  }
}

export function recordImportViews(batch: DemoImport, today: string): void {
  for (const row of batch.rows) {
    if (row.dismissed || row.duplicate || row.error || row.expenseId || row.lastViewedOn === today) continue;
    row.lastViewedOn = today;
    row.viewCount = (row.viewCount ?? 0) + 1;
    if (row.viewCount >= 3) row.dismissed = true;
  }
}

export function wasDismissedBefore(state: DemoState, fingerprint: string | null): boolean {
  return !!fingerprint && state.imports.some((batch) => batch.createdBy === state.currentUserId
    && batch.rows.some((row) => row.fingerprint === fingerprint && row.dismissed));
}

export function dismissImportRow(state: DemoState, importId: string, rowId: string): DemoImport {
  const batch = state.imports.find((item) => item.id === importId && item.createdBy === state.currentUserId);
  if (!batch) throw new ApiError('Импорт не найден', undefined, 404);
  if (batch.status !== 'pending') {
    throw new ApiError('Скрывать предложения можно только в неподтверждённом импорте', undefined, 409);
  }
  const row = batch.rows.find((item) => item.id === rowId);
  if (!row) throw new ApiError('Строка импорта не найдена', undefined, 404);
  row.dismissed = true;
  return batch;
}
