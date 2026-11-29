import { useEffect, useState } from 'react';
import { Check, Users, CloseIcon } from '../components/ui/icons';
import { T } from '@admiral-ds/react-ui';
import type { AuditEvent, User } from '../types';
import {
  approveMember,
  errorMessage,
  getFamilyAudit,
  rejectMember,
} from '../api/client';
import { useAsyncAction } from '../hooks/useAsyncAction';
import { useFamilyStore } from '../store/familyStore';
import { useUIStore } from '../store/uiStore';
import { plural } from '../utils/date';
import { InvitePanel } from '../components/family/InvitePanel';
import { Card, PageHeader, SectionHeader } from '../components/ui/Card';
import { Avatar, Badge } from '../components/ui/Misc';
import { Button } from '../components/ui/Button';
import { Disclosure } from '../components/ui/Disclosure';

export function FamilyPage() {
  const family = useFamilyStore((s) => s.family);
  const currentUserId = useFamilyStore((s) => s.currentUserId);
  if (!family) return null;
  const ownerName = family.members.find((member) => member.id === family.ownerId || member.isOwner)?.name ?? 'владелец семьи';

  return (
    <>
      <PageHeader title="Семья" />

      <div className="grid gap-5 lg:grid-cols-2 items-start">
        <div className="space-y-5 min-w-0">
          <Card tone="brand" className="family-hero p-5 sm:p-6">
            <div className="flex items-center gap-4 mb-5">
              <span className="family-hero-icon flex h-12 w-12 shrink-0 items-center justify-center rounded-[12px]" aria-hidden>
                <Users size={22} />
              </span>
              <div className="min-w-0">
                <T as="h2" font="Header/H4" color="Special/Static White" className="break-words">{family.name}</T>
                <p className="text-ink-2">
                  {family.members.length} {plural(family.members.length, 'участник', 'участника', 'участников')}
                </p>
              </div>
            </div>
            <ul className="member-grid">
              {family.members.map((m) => (
                <li key={m.id} className="flex min-w-0 items-center gap-2 family-member-tile">
                  <Avatar user={m} />
                  <div className="flex-1 min-w-0">
                    <span className="block font-medium text-ink truncate">{m.name}</span>
                    {(m.isOwner || m.id === currentUserId) && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {m.isOwner && <span className="account-tag">Владелец</span>}
                        {m.id === currentUserId && <Badge tone="accent">Вы</Badge>}
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            {family.members.length === 1 && (
              <p className="text-ink-2 mt-3">Пока вы один. Пригласите партнёра — расходы и план станут общими.</p>
            )}
          </Card>

          <JoinRequestsCard canDecide={!!family.isOwner} ownerName={ownerName} />
          {(
            <Card className="p-5">
              <SectionHeader title="Приглашение" subtitle="Каждого нового участника подтверждает владелец" />
              <InvitePanel />
            </Card>
          )}

        </div>

        <div className="space-y-5 min-w-0">
          <AuditHistoryCard />
          <FamilyFaq />
        </div>
      </div>
    </>
  );
}

function AuditHistoryCard() {
  const [items, setItems] = useState<AuditEvent[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async (next?: string | null) => {
    setLoading(true);
    setError(null);
    try {
      const page = await getFamilyAudit(next);
      setItems((current) => next ? [...current, ...page.items] : page.items);
      setCursor(page.nextCursor);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    getFamilyAudit().then(
      (page) => {
        if (!active) return;
        setItems(page.items);
        setCursor(page.nextCursor);
      },
      (cause) => { if (active) setError(errorMessage(cause)); },
    ).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  return (
    <Card className="p-5">
      <SectionHeader title="История изменений" subtitle="Действия подтверждённых участников" />
      {items.length ? (
        <ul className="divide-y divide-line">
          {items.map((event) => (
            <li key={event.id} className="py-3 first:pt-0">
              <p className="font-medium text-ink">{event.summary}</p>
              <p className="mt-1 text-sm text-ink-3">
                {event.actorName} · {new Date(event.createdAt).toLocaleString('ru-RU')}
              </p>
            </li>
          ))}
        </ul>
      ) : !loading && !error ? <p className="text-ink-2">История пока пуста.</p> : null}
      {error && <p className="text-sm text-danger" role="alert">{error}</p>}
      {cursor && <Button className="mt-3" variant="secondary" size="sm" loading={loading}
        onClick={() => { void load(cursor); }}>Показать ещё</Button>}
      {loading && !items.length && <p className="text-ink-3">Загружаем историю…</p>}
    </Card>
  );
}

const FAQ = [
  ['Как пополнить общий счёт?', 'Откройте «Обзор» и нажмите «Пополнить общий счёт». Сумма увеличит остаток и отразится во взносах участника.'],
  ['Откуда берётся сумма к внесению?', 'Из доли участника в разделённых покупках и платежах вычитаются его взносы и личная оплата разделённых покупок. Покупки с общего счёта без деления уменьшают остаток счёта.'],
  ['Где посмотреть взносы семьи?', 'Откройте «Аналитика» → «Взносы участников». Там видны доли участников, суммы к внесению и последние пополнения за выбранный месяц.'],
  ['Как разделить покупку?', 'При записи покупки выберите источник и способ деления: поровну, в долях или без деления. Если задать доли вручную, их сумма должна быть 100%.'],
  ['Как оплатить обязательный платёж?', 'Для платежей с общего счёта доступна кнопка «Оплатить сейчас». Она фиксирует списание в семейном бюджете. Если вы уже рассчитались с поставщиком, нажмите «Записать оплату».'],
  ['Что происходит со взносом в цель?', 'Общий счёт и накопления по выбранной цели увеличиваются на сумму взноса.'],
  ['Как пригласить участника?', 'Отправьте ссылку или код. Новый участник получит доступ к бюджету после подтверждения владельцем.'],
  ['Кто может изменить записи?', 'Любой подтверждённый участник может изменить бюджет, обязательные платежи и покупки. Составом семьи управляет владелец.'],
] as const;

function FamilyFaq() {
  const setProfileOpen = useUIStore((state) => state.setProfileOpen);
  return (
    <Card className="px-3 py-3">
      <h2 className="px-3 py-2 font-semibold">Частые вопросы</h2>
      <div className="space-y-1">
        <Disclosure title="Кто видит мои деньги?">
          <ul className="list-disc space-y-2 pl-5 text-sm text-ink-2">
            <li>Все участники видят общий счёт, покупки и платёжки семьи, а также сколько внёс каждый.</li>
            <li>Личные покупки по карте видны только вам, пока вы сами не добавите их в семейные расходы.</li>
            <li>Ваши личные счета и остальные операции по карте семья не видит.</li>
            <li>Владелец подтверждает новых участников, но после этого видит не больше остальных.</li>
          </ul>
          <Button className="mt-3 !px-0" size="sm" variant="ghost"
            onClick={() => setProfileOpen(true, 'access')}>Доступ и видимость данных</Button>
        </Disclosure>
        {FAQ.map(([question, answer]) => (
          <Disclosure key={question} title={question}>
            <p className="text-sm text-ink-2">{answer}</p>
          </Disclosure>
        ))}
      </div>
    </Card>
  );
}

/** People who joined by code: all members see requests, only the owner sees decision buttons. */
function JoinRequestsCard({ canDecide, ownerName }: { canDecide: boolean; ownerName: string }) {
  const pending = useFamilyStore((s) => s.family?.pendingMembers ?? []);
  if (pending.length === 0) return null;

  return (
    <Card className="p-5">
      <SectionHeader
        title="Хотят присоединиться"
        subtitle="Ожидающие не видят бюджет до решения владельца семьи."
      />
      <ul className="divide-y divide-line">
        {pending.map((m) => (
          <JoinRequestRow key={m.id} member={m} canDecide={canDecide} ownerName={ownerName} />
        ))}
      </ul>
    </Card>
  );
}

function JoinRequestRow({ member, canDecide, ownerName }: { member: User; canDecide: boolean; ownerName: string }) {
  const addToast = useUIStore((s) => s.addToast);
  const approve = useAsyncAction(approveMember);
  const decline = useAsyncAction(rejectMember);
  const busy = approve.pending || decline.pending;
  const error = approve.error ?? decline.error;

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-3">
        <Avatar user={member} />
        <span className="flex-1 min-w-0">
          <span className="block font-medium text-ink truncate">{member.name}</span>
          <span className="block text-sm text-ink-2">Ожидает подтверждения</span>
        </span>
        {canDecide ? (
          <div className="flex w-full gap-2 sm:w-auto">
            <Button
              size="sm"
              icon={<Check size={15} />}
              loading={approve.pending}
              disabled={busy}
              onClick={async () => {
                const res = await approve.run(member.id);
                if (res.ok) addToast(`${member.name} теперь в семье`);
              }}
            >
              Принять
            </Button>
            <Button
              size="sm"
              variant="ghost"
              icon={<CloseIcon size={15} />}
              loading={decline.pending}
              disabled={busy}
              aria-label={`Отклонить заявку ${member.name}`}
              onClick={async () => {
                const res = await decline.run(member.id);
                if (res.ok) addToast(`Заявка ${member.name} отклонена`, 'info');
              }}
            >
              Отклонить
            </Button>
          </div>
        ) : (
          <p className="w-full pl-[3.25rem] text-sm text-ink-2 sm:pl-0">Решение принимает владелец: {ownerName}</p>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-danger mt-2">{error}</p>}
    </li>
  );
}
