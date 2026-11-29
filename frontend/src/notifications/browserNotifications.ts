import { useFamilyStore } from '../store/familyStore';
import { useUIStore } from '../store/uiStore';
import type { AppNotification } from '../types';

const importedAt = Date.now();
const seenByMember = new Map<string, Set<string>>();

function expenseId(item: AppNotification): string | null {
  const value = item.data.expenseId;
  return typeof value === 'string' && value ? value : null;
}

function openExpense(id: string): void {
  window.focus();
  const ui = useUIStore.getState();
  ui.setTab('records');
  ui.openModal({ type: 'expenseDetails', expenseId: id });
}

function showSystemNotification(item: AppNotification, id: string): void {
  if (document.visibilityState !== 'hidden' || !('Notification' in window) || Notification.permission !== 'granted') return;
  const notification = new Notification('Общий план', {
    body: item.body,
    tag: `split-expense:${item.id}`,
  });
  notification.onclick = () => {
    notification.close();
    openExpense(id);
  };
}

/** Вызывается существующим realtime-потоком после появления новых серверных уведомлений. */
export function showNewSplitNotifications(items: AppNotification[]): void {
  const memberId = useFamilyStore.getState().currentUserId;
  if (!memberId) return;
  const seen = seenByMember.get(memberId) ?? new Set<string>();
  seenByMember.set(memberId, seen);

  for (const item of items) {
    if (item.kind !== 'split_expense' || seen.has(item.id)) continue;
    seen.add(item.id);
    const id = expenseId(item);
    // Старые непрочитанные записи не превращаются в тосты после обычной перезагрузки страницы.
    if (item.readAt !== null || item.createdAt < importedAt - 5_000 || !id) continue;
    useUIStore.getState().addToast(item.body, 'info', { label: 'Открыть', onClick: () => openExpense(id) });
    showSystemNotification(item, id);
  }
}

export function browserNotificationPermission(): NotificationPermission | 'unsupported' {
  return 'Notification' in window ? Notification.permission : 'unsupported';
}

export async function requestBrowserNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!('Notification' in window)) return 'unsupported';
  return Notification.requestPermission();
}
