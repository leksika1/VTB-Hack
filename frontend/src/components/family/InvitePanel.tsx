import { useState } from 'react';
import { Check, Copy, LinkIcon, Share } from '../ui/icons';
import { createInviteLink } from '../../api/client';
import { useAsyncAction } from '../../hooks/useAsyncAction';
import { useFamilyStore } from '../../store/familyStore';
import { useUIStore } from '../../store/uiStore';
import { formatDateShort, toISODate } from '../../utils/date';
import { Button } from '../ui/Button';
import { FormError } from '../ui/Field';
import { buildInviteUrl } from './invite';

/**
 * Invite link and family code. Both create a request that only the owner can approve.
 * The link code is returned by the server only once, so the created link is kept for this tab.
 */
export function InvitePanel() {
  const family = useFamilyStore((s) => s.family);
  const addToast = useUIStore((s) => s.addToast);
  const links = useUIStore((s) => s.inviteLinks);
  const rememberInviteLink = useUIStore((s) => s.rememberInviteLink);
  const create = useAsyncAction(createInviteLink);
  const role = 'member' as const;
  const [copied, setCopied] = useState<'link' | 'code' | null>(null);
  if (!family) return null;
  if (family.isDemo) {
    return (
      <p className="text-ink-2">
        Демо-семья видна только вам: пригласить в неё нельзя. Чтобы показать совместную работу, создайте свою семью
        или войдите в тестовую через ВТБ ID.
      </p>
    );
  }

  // Kept only for this tab, so it cannot outlive its 7 days unnoticed
  const link = links[`${family.id}:${role}`] ?? null;
  const code = family.inviteCode;

  const onCreate = async () => {
    const res = await create.run(role);
    if (!res.ok || !res.value.code) return;
    rememberInviteLink(family.id, role, { url: buildInviteUrl(res.value.code), expiresAt: res.value.expiresAt });
  };

  const copy = async (value: string, kind: 'link' | 'code') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
      addToast(kind === 'link' ? 'Ссылка-приглашение скопирована' : 'Код семьи скопирован');
      setTimeout(() => setCopied(null), 2000);
    } catch {
      addToast('Не удалось скопировать. Выделите ссылку и скопируйте вручную.', 'error');
    }
  };

  const share = async (url: string) => {
    try {
      await navigator.share({ title: `Приглашение в «${family.name}»`, url });
    } catch {
      /* user cancelled */
    }
  };

  return (
    <div>
      {link ? (
        <>
          <div className="invite-value mt-3 break-all select-all">{link.url}</div>
          <div className="flex flex-wrap items-center gap-2.5 mt-3">
            <Button icon={copied === 'link' ? <Check size={16} /> : <Copy size={16} />}
              onClick={() => copy(link.url, 'link')}>
              {copied === 'link' ? 'Скопировано' : 'Скопировать ссылку'}
            </Button>
            {typeof navigator.share === 'function' && (
              <Button variant="secondary" icon={<Share size={16} />} onClick={() => share(link.url)}>
                Поделиться
              </Button>
            )}
          </div>
          <p className="text-[13px] text-ink-3 mt-2">
            Заявку по ссылке подтверждает владелец. Ссылка действует до {formatDateShort(toISODate(new Date(link.expiresAt)))}.
            Сохраните её сейчас — после перезагрузки страницы ссылку покажем только новую.
          </p>
        </>
      ) : (
        <>
          <Button className="mt-3" icon={<LinkIcon size={16} />} loading={create.pending} onClick={onCreate}>
            Создать ссылку-приглашение
          </Button>
          <p className="text-[13px] text-ink-3 mt-2">
            Новый участник получит доступ к бюджету после подтверждения владельцем. Ссылка действует 7 дней.
          </p>
        </>
      )}
      {create.error && <FormError>{create.error}</FormError>}

      {code && (
        <div className="mt-4 border-t border-line pt-4">
          <p className="text-sm font-medium text-ink-2">Код семьи</p>
          <div className="mt-2 flex flex-wrap items-center gap-2.5">
            <code className="invite-code select-all">{code}</code>
            <Button size="sm" variant="secondary"
              icon={copied === 'code' ? <Check size={16} /> : <Copy size={16} />}
              onClick={() => copy(code, 'code')}>
              {copied === 'code' ? 'Скопировано' : 'Скопировать'}
            </Button>
          </div>
          <p className="mt-2 text-[13px] text-ink-3">Вошедший по коду увидит данные семьи после вашего подтверждения.</p>
        </div>
      )}
    </div>
  );
}
