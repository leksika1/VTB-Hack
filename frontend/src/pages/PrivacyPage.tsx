import { useEffect, useState, type ReactNode } from 'react';
import { T } from '@admiral-ds/react-ui';
import { getLegalInfo, type LegalInfo } from '../api/client';
import { BrandMark } from '../components/layout/AppShell';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { useFamilyStore } from '../store/familyStore';

const LEGAL_PLACEHOLDER: LegalInfo = {
  operatorName: '<наименование оператора>',
  operatorContact: '',
  policyVersion: '2026-11-29',
};

export function PrivacyPage() {
  const isDemo = useFamilyStore((state) => state.family?.isDemo === true);
  const [legal, setLegal] = useState(LEGAL_PLACEHOLDER);

  useEffect(() => {
    if (isDemo) return;
    let active = true;
    getLegalInfo().then((value) => active && setLegal(value)).catch(() => {});
    return () => { active = false; };
  }, [isDemo]);
  const displayedLegal = isDemo ? LEGAL_PLACEHOLDER : legal;

  return (
    <div className="min-h-screen bg-page px-4 py-6 sm:py-10">
      <main className="mx-auto max-w-3xl">
        <div className="mb-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3"><BrandMark size={36} /><T font="Header/H5">Общий план</T></div>
          <Button variant="secondary" onClick={() => { window.location.href = '/'; }}>В приложение</Button>
        </div>
        <Card className="space-y-6 p-5 sm:p-8">
          <div>
            <T as="h1" font="Header/H2">Политика обработки персональных данных</T>
            <p className="mt-2 text-sm text-ink-3">Версия {displayedLegal.policyVersion}</p>
          </div>

          <PolicySection title="Оператор">
            Оператор персональных данных — {displayedLegal.operatorName}.
            {displayedLegal.operatorContact
              ? ` Контакт: ${displayedLegal.operatorContact}.`
              : ' Контакт будет указан оператором до пилота.'}
          </PolicySection>
          <PolicySection title="Какие данные обрабатываются">
            Имя участника, e-mail при его подключении, идентификатор ВТБ ID (sub), сведения об операциях общего бюджета,
            платёжные реквизиты и загруженные пользователем выписки. Токены сессий и значения для входа хранятся в
            защищённой форме, необходимой для работы приложения.
          </PolicySection>
          <PolicySection title="Цели и основание">
            Данные нужны для входа, ведения общего семейного бюджета, расчёта долей, платежей, уведомлений, выгрузки
            данных и защиты операций. Основание обработки — согласие пользователя, подтверждаемое до создания участника.
          </PolicySection>
          <PolicySection title="Хранение">
            В пилоте данные размещаются в инфраструктуре оператора в РФ. Сессии закрываются не позднее чем через 30 дней,
            уведомления и почтовая очередь удаляются через 90 дней, записи идемпотентности — через 24 часа,
            неподтверждённые импорты — через 7 дней, журнал действий —
            через 365 дней. Финансовые записи семьи сохраняются, пока они нужны участникам общего бюджета.
          </PolicySection>
          <PolicySection title="Защита">
            Открытый личный ID и платёжные реквизиты шифруются в базе AES-256-GCM. Токены сессий, коды приглашений и
            поисковый хеш личного ID не хранятся в открытом виде. Журнал действий не содержит тел запросов, токенов и реквизитов.
          </PolicySection>
          <PolicySection title="Права пользователя">
            В настройках профиля можно посмотреть свой профиль, изменить e-mail и настройки, скачать JSON-выгрузку,
            удалить e-mail, отвязать ВТБ ID и удалить персональные данные. Удаление данных одновременно означает отзыв согласия.
            Финансовые записи семьи останутся обезличенными; владельцу перед удалением нужно передать владение.
          </PolicySection>
          <PolicySection title="Ограничения пилота">
            До банковского пилота оператору предстоит утвердить локализацию и сроки хранения, определить класс ИСПДн,
            провести необходимые оценки и аттестацию и заменить программный ключ шифрования на KMS/HSM банка.
          </PolicySection>
        </Card>
      </main>
    </div>
  );
}

function PolicySection({ title, children }: { title: string; children: ReactNode }) {
  return <section><T as="h2" font="Header/H5">{title}</T><p className="mt-2 leading-6 text-ink-2">{children}</p></section>;
}
