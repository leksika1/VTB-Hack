import { useState } from 'react';
import { Hourglass, LogOut, Refresh } from '../components/ui/icons';
import { leaveFamily, reloadState } from '../api/client';
import { useAsyncAction } from '../hooks/useAsyncAction';
import { useCurrentUser, useFamilyStore } from '../store/familyStore';
import { useUIStore } from '../store/uiStore';
import { BrandMark } from '../components/layout/AppShell';
import { Button } from '../components/ui/Button';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { FormError } from '../components/ui/Field';
import { Presence } from '../components/ui/Presence';
import { WelcomeStory } from '../components/layout/WelcomeStory';

/**
 * Joined by a family code or link: until the owner approves, the family data is hidden (family.pending).
 * The event stream tells us about the approval, and the app opens by itself.
 */
export function WaitingApprovalPage() {
  const family = useFamilyStore((s) => s.family);
  const user = useCurrentUser();
  const addToast = useUIStore((s) => s.addToast);
  const reload = useAsyncAction(reloadState);
  const leave = useAsyncAction(leaveFamily);
  const [confirmLeave, setConfirmLeave] = useState(false);
  if (!family) return null;

  return (
    <div className="welcome">
      <header className="welcome-brand"><BrandMark size={36} /><span>Общий план</span></header>
      <main className="welcome-layout">
        <WelcomeStory />
        <section className="welcome-panel">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-[12px] bg-warning-soft text-warning" aria-hidden>
            <Hourglass size={22} />
          </div>
          <h1 className="break-words text-[28px] font-semibold leading-tight text-ink">Ждём подтверждения</h1>
          <p className="mt-2 text-ink-2">
            {user ? `${user.name}, вы` : 'Вы'} отправили заявку в «{family.name}». Владелец семьи увидит её на вкладке
            «Семья». Как только он подтвердит вход, здесь откроются бюджет и расходы — обновлять страницу не нужно.
          </p>
          <p className="mt-3 text-sm text-ink-3">Пока заявка не подтверждена, данные семьи не видны — так код не даст доступа постороннему.</p>

          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
            <Button className="flex-1" variant="secondary" icon={<Refresh size={16} />} loading={reload.pending}
              onClick={async () => {
                const res = await reload.run();
                if (res.ok && useFamilyStore.getState().family?.pending) addToast('Заявку ещё не подтвердили', 'info');
              }}>
              Проверить
            </Button>
            <Button className="flex-1" variant="ghost" icon={<LogOut size={16} />} onClick={() => setConfirmLeave(true)}>
              Отменить заявку
            </Button>
          </div>
          {reload.error && <FormError>{reload.error}</FormError>}
        </section>
      </main>

      <Presence show={confirmLeave}>
        <ConfirmDialog
          title="Отменить заявку?"
          confirmLabel="Отменить заявку"
          pending={leave.pending}
          error={leave.error}
          onCancel={() => setConfirmLeave(false)}
          onConfirm={async () => {
            const res = await leave.run();
            if (res.ok) addToast('Заявка отменена', 'info');
          }}
        >
          <p>Чтобы войти в «{family.name}» позже, понадобится код или ссылка-приглашение.</p>
        </ConfirmDialog>
      </Presence>
    </div>
  );
}
