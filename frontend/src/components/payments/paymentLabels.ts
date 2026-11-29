import type { Payment, RecurrenceFrequency, SplitMode } from '../../types';

export const recurrenceLabels: Record<RecurrenceFrequency, string> = {
  once: 'Разово',
  weekly: 'Каждую неделю',
  monthly: 'Каждый месяц',
  quarterly: 'Каждый квартал',
  yearly: 'Каждый год',
  custom: 'Свой период',
};

export function paymentMethodLabel(payment: Payment): string {
  if (payment.paymentMethod === 'autopay') return 'Автоплатёж';
  if (payment.paymentMethod === 'transfer') return 'Перевод вручную';
  return 'Онлайн-оплата';
}

export const splitLabels: Record<SplitMode, string> = {
  none: 'Без деления',
  equal: 'Поровну',
  shares: 'В долях',
};
