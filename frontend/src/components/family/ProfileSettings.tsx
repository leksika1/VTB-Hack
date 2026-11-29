import { useEffect, useRef, useState } from 'react';
import { CheckboxField, Option, RadioButton, Select, T } from '@admiral-ds/react-ui';
import type { AutoTopupFrequency, AutoTopupRule, Me, UserPreferences } from '../../types';
import {
  deleteAutoTopup, deleteMyData, downloadMyData, errorMessage, getAutoTopups, getMe,
  getOidcConfig, getPreferences, leaveFamily, startOidc, switchDemoUser, unlinkOidc,
  subscribeToDataChanges, updateAutoTopup, updatePreferences, type OidcConfig,
} from '../../api/client';
import { useAsyncAction } from '../../hooks/useAsyncAction';
import { useFamilyStore } from '../../store/familyStore';
import { useUIStore, type Theme } from '../../store/uiStore';
import { switchTheme } from '../../utils/theme';
import { amountToInput, formatCurrency, parseAmount, validateAmount } from '../../utils/currency';
import {
  browserNotificationPermission,
  requestBrowserNotificationPermission,
} from '../../notifications/browserNotifications';
import { Bank, DeleteIcon, Download, LogOut, Verified } from '../ui/icons';
import { Card, SectionHeader } from '../ui/Card';
import { Badge } from '../ui/Misc';
import { Button } from '../ui/Button';
import { ChoiceChip } from '../ui/ChoiceChip';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Presence } from '../ui/Presence';
import { AmountField, FormError } from '../ui/Field';

export function ProfileSettings({ focusSection = 'settings' }: { focusSection?: 'settings' | 'access' }) {
  const demo = useFamilyStore((state) => state.family?.isDemo);
  return (
    <div className="divide-y divide-line">
      {!demo && <ParticipantIdCard />}
      {!demo && <VtbIdCard />}
      <AccessCard focus={focusSection === 'access'} />
      <AutoTopupSettingsCard />
      <SplitNotificationsCard />
      <AppearanceCard />
      <DataRightsCard />
      {demo && <DemoCard />}
      <LeaveCard />
    </div>
  );
}

function AutoTopupSettingsCard() {
  const currentUserId = useFamilyStore((state) => state.currentUserId);
  const openModal = useUIStore((state) => state.openModal);
  const addToast = useUIStore((state) => state.addToast);
  const [rules, setRules] = useState<AutoTopupRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = () => getAutoTopups().then((items) => {
      if (active) setRules(items);
    }, (reason) => {
      if (active) setError(errorMessage(reason));
    }).finally(() => {
      if (active) setLoading(false);
    });
    void load();
    const unsubscribe = subscribeToDataChanges(() => void load());
    return () => { active = false; unsubscribe(); };
  }, []);

  const replace = (rule: AutoTopupRule) => setRules((items) => items.map((item) => item.id === rule.id ? rule : item));
  const toggle = async (rule: AutoTopupRule, enabled: boolean) => {
    setBusyId(rule.id);
    setError('');
    try {
      replace(await updateAutoTopup(rule.id, { enabled }));
      addToast(enabled ? 'Автопополнение включено' : 'Автопополнение приостановлено', 'info');
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusyId(null);
    }
  };
  const remove = async (rule: AutoTopupRule) => {
    setBusyId(rule.id);
    setError('');
    try {
      await deleteAutoTopup(rule.id);
      setRules((items) => items.filter((item) => item.id !== rule.id));
      addToast('Автопополнение удалено', 'info');
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusyId(null);
    }
  };

  const own = rules.filter((rule) => rule.memberId === currentUserId);
  const others = rules.filter((rule) => rule.memberId !== currentUserId);
  return (
    <Card className="p-5">
      <SectionHeader title="Автопополнение" subtitle="Регулярные взносы на общий счёт"
        action={<Button size="sm" variant="secondary" disabled={own.length >= 3}
          onClick={() => openModal({ type: 'accountContribution' })}>Настроить</Button>} />
      {loading && <p className="text-sm text-ink-2">Загружаем правила…</p>}
      {!loading && rules.length === 0 && <p className="text-sm text-ink-2">Автопополнения пока не настроены.</p>}
      <div className="space-y-3">
        {own.map((rule) => editing === rule.id ? (
          <AutoTopupEditor key={rule.id} rule={rule} onCancel={() => setEditing(null)} onSaved={(saved) => {
            replace(saved);
            setEditing(null);
            addToast('Расписание обновлено');
          }} />
        ) : (
          <div key={rule.id} className="rounded-control border border-line p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-semibold text-ink">{formatCurrency(rule.amount)}</p>
                <p className="text-sm text-ink-2">{autoTopupSchedule(rule)}</p>
                <p className="mt-1 text-xs text-ink-3">Следующее: {formatIsoDate(rule.nextRunOn)}</p>
              </div>
              <CheckboxField checked={rule.enabled} disabled={busyId === rule.id}
                onChange={(event) => void toggle(rule, event.target.checked)}>Включено</CheckboxField>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => setEditing(rule.id)}>Изменить</Button>
              <Button size="sm" variant="ghost" loading={busyId === rule.id} onClick={() => void remove(rule)}>Удалить</Button>
            </div>
          </div>
        ))}
        {others.length > 0 && <div className="pt-2">
          <p className="mb-2 text-sm font-medium text-ink">Правила других участников</p>
          <div className="space-y-2">
            {others.map((rule) => <div key={rule.id} className="rounded-control bg-surface-muted p-3">
              <div className="flex flex-wrap justify-between gap-2">
                <div><p className="font-medium text-ink">{rule.memberName} · {formatCurrency(rule.amount)}</p>
                  <p className="text-sm text-ink-2">{autoTopupSchedule(rule)}</p></div>
                <Badge tone={rule.enabled ? 'success' : 'neutral'}>{rule.enabled ? 'Включено' : 'Выключено'}</Badge>
              </div>
            </div>)}
          </div>
        </div>}
      </div>
      {error && <div className="mt-3"><FormError>{error}</FormError></div>}
    </Card>
  );
}

function AutoTopupEditor({ rule, onCancel, onSaved }: {
  rule: AutoTopupRule;
  onCancel: () => void;
  onSaved: (rule: AutoTopupRule) => void;
}) {
  const [amount, setAmount] = useState(amountToInput(rule.amount));
  const [frequency, setFrequency] = useState<AutoTopupFrequency>(rule.frequency);
  const [dayOfWeek, setDayOfWeek] = useState(String(rule.dayOfWeek ?? 1));
  const [dayOfMonth, setDayOfMonth] = useState(String(rule.dayOfMonth ?? 1));
  const [lastDay, setLastDay] = useState(rule.lastDay);
  const [submitted, setSubmitted] = useState(false);
  const save = useAsyncAction((input: Parameters<typeof updateAutoTopup>[1]) => updateAutoTopup(rule.id, input));
  const submit = async () => {
    setSubmitted(true);
    const value = parseAmount(amount);
    if (value === null || validateAmount(amount)) return;
    const result = await save.run({
      amount: value,
      frequency,
      dayOfWeek: frequency === 'weekly' ? Number(dayOfWeek) : null,
      dayOfMonth: frequency === 'monthly' && !lastDay ? Number(dayOfMonth) : null,
      lastDay: frequency === 'monthly' && lastDay,
    });
    if (result.ok) onSaved(result.value);
  };
  return (
    <div className="space-y-3 rounded-control border border-accent p-3">
      <AmountField label="Сумма автопополнения" value={amount} onChange={(event) => setAmount(event.target.value)}
        error={submitted ? validateAmount(amount) : null} />
      <div className="flex flex-wrap gap-2">
        <ChoiceChip selected={frequency === 'monthly'} onClick={() => setFrequency('monthly')}>Ежемесячно</ChoiceChip>
        <ChoiceChip selected={frequency === 'weekly'} onClick={() => setFrequency('weekly')}>Еженедельно</ChoiceChip>
      </div>
      {frequency === 'weekly' ? <ScheduleSelect label="День недели" value={dayOfWeek} onChange={setDayOfWeek}
        options={WEEKDAYS.map((label, index) => [String(index + 1), label])} /> : <>
        <CheckboxField checked={lastDay} onChange={(event) => setLastDay(event.target.checked)}>Последний день месяца</CheckboxField>
        {!lastDay && <ScheduleSelect label="День месяца" value={dayOfMonth} onChange={setDayOfMonth}
          options={Array.from({ length: 28 }, (_, index) => [String(index + 1), String(index + 1)])} />}
      </>}
      {save.error && <FormError>{save.error}</FormError>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" loading={save.pending} onClick={() => void submit()}>Сохранить</Button>
        <Button size="sm" variant="ghost" disabled={save.pending} onClick={onCancel}>Отмена</Button>
      </div>
    </div>
  );
}

function ScheduleSelect({ label, value, onChange, options }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: string[][];
}) {
  return <label className="block text-sm text-ink-2">{label}
    <Select className="mt-1 w-full" value={value} onChange={(event) => onChange(event.target.value)}>
      {options.map(([key, text]) => <Option key={key} value={key}>{text}</Option>)}
    </Select>
  </label>;
}

function SplitNotificationsCard() {
  const addToast = useUIStore((state) => state.addToast);
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);
  const [permission, setPermission] = useState(browserNotificationPermission);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    getPreferences().then((value) => active && setPreferences(value), (reason) => active && setError(errorMessage(reason)));
    return () => { active = false; };
  }, []);

  const toggle = async (enabled: boolean) => {
    if (!preferences) return;
    setSaving(true);
    setError('');
    try {
      setPreferences(await updatePreferences({ splitNotifications: enabled }));
      addToast(enabled ? 'Уведомления о тратах включены' : 'Уведомления о тратах выключены', 'info');
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setSaving(false);
    }
  };
  const askPermission = async () => {
    const result = await requestBrowserNotificationPermission();
    setPermission(result);
    if (result === 'granted') addToast('Уведомления в браузере разрешены');
    else if (result === 'denied') addToast('Браузер запретил системные уведомления', 'error');
    else addToast('Этот браузер не поддерживает системные уведомления', 'error');
  };
  return (
    <Card className="p-5">
      <SectionHeader title="Уведомления о новых тратах" subtitle="Когда у вас появилась доля в покупке" />
      <CheckboxField checked={preferences?.splitNotifications ?? true} disabled={!preferences || saving}
        onChange={(event) => void toggle(event.target.checked)}>Показывать уведомления</CheckboxField>
      <p className="mt-2 text-sm text-ink-2">В приложении появится короткий тост. Скрытая вкладка может показать системное уведомление.</p>
      <Button className="mt-3" size="sm" variant="secondary" disabled={permission === 'granted'} onClick={() => void askPermission()}>
        {permission === 'granted' ? 'Уведомления в браузере разрешены' : permission === 'denied'
          ? 'Уведомления заблокированы браузером' : 'Разрешить уведомления в браузере'}
      </Button>
      {error && <div className="mt-3"><FormError>{error}</FormError></div>}
    </Card>
  );
}

const WEEKDAYS = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];

function autoTopupSchedule(rule: AutoTopupRule): string {
  if (rule.frequency === 'weekly') return `Еженедельно, ${WEEKDAYS[(rule.dayOfWeek ?? 1) - 1].toLowerCase()}`;
  return rule.lastDay ? 'Ежемесячно, в последний день' : `Ежемесячно, ${rule.dayOfMonth}-го числа`;
}

function formatIsoDate(value: string): string {
  const [year, month, day] = value.split('-');
  return `${day}.${month}.${year}`;
}

function DataRightsCard() {
  const family = useFamilyStore((s) => s.family);
  const addToast = useUIStore((s) => s.addToast);
  const download = useAsyncAction(downloadMyData);
  const remove = useAsyncAction(deleteMyData);
  const [confirm, setConfirm] = useState(false);
  return (
    <Card className="p-5">
      <SectionHeader title="Мои персональные данные" subtitle="Выгрузка, отзыв согласия и удаление" />
      <p className="text-ink-2">
        Выгрузка содержит ваш профиль, настройки и связанные с вами операции. Отзыв согласия выполняется удалением данных.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="secondary" icon={<Download size={16} />} loading={download.pending} onClick={async () => {
          const result = await download.run();
          if (result.ok) addToast('Выгрузка подготовлена', 'info');
        }}>Скачать мои данные</Button>
        <Button variant="ghost" icon={<DeleteIcon size={16} />} onClick={() => setConfirm(true)}>Удалить мои данные</Button>
      </div>
      {download.error && <p className="mt-2 text-sm text-danger" role="alert">{download.error}</p>}
      <Presence show={confirm}>
        <ConfirmDialog title="Удалить мои данные?" confirmLabel="Удалить данные" pending={remove.pending}
          error={remove.error} onCancel={() => setConfirm(false)} onConfirm={async () => { await remove.run(); }}>
          <p>Согласие будет отозвано, вход и личные данные удалены. Записи общего бюджета останутся обезличенными.</p>
          {family?.isOwner && !family.isDemo && <p>Вы владелец семьи: если в ней есть другие участники, сначала передайте владение. Если вы единственный участник, семья будет удалена целиком.</p>}
        </ConfirmDialog>
      </Presence>
    </Card>
  );
}

function AccessCard({ focus }: { focus: boolean }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!focus) return;
    const timer = window.setTimeout(() => {
      ref.current?.focus({ preventScroll: true });
      ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return () => window.clearTimeout(timer);
  }, [focus]);

  return (
    <div ref={ref} tabIndex={-1} aria-labelledby="profile-access-title" className="rounded-card outline-none">
      <Card className="p-5">
        <SectionHeader id="profile-access-title" title="Доступ и видимость данных" />
        <div className="space-y-2 text-ink-2">
          <p>Общий счёт и операции видят все подтверждённые участники семьи.</p>
          <p>Личные покупки по карте видны только вам, пока вы не добавите их в общий бюджет.</p>
        </div>
      </Card>
    </div>
  );
}

function ParticipantIdCard() {
  const addToast = useUIStore((s) => s.addToast);
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => {
    let alive = true;
    getMe().then((value) => alive && setMe(value), () => { });
    return () => { alive = false; };
  }, []);

  if (!me?.loginId) return null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(me.loginId!);
      addToast('Личный ID скопирован', 'info');
    } catch {
      addToast('Не удалось скопировать ID', 'error');
    }
  };
  return (
    <Card className="p-5">
      <SectionHeader title="Личный ID для входа" />
      <p className="text-ink-2">Храните его как пароль: по этому ID можно открыть только ваш профиль участника.</p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <code className="rounded-control bg-surface-muted px-3 py-2 text-lg font-semibold tracking-wider">{me.loginId}</code>
        <Button variant="secondary" size="sm" onClick={copy}>Скопировать</Button>
      </div>
    </Card>
  );
}

/** VTB ID: sign in through the bank instead of a device token. Shown only when the backend has it enabled */
function VtbIdCard() {
  const addToast = useUIStore((s) => s.addToast);
  const [config, setConfig] = useState<OidcConfig | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [linking, setLinking] = useState(false);
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const unlink = useAsyncAction(unlinkOidc);

  useEffect(() => {
    let alive = true;
    getOidcConfig().then((c) => {
      if (!alive) return;
      setConfig(c);
      if (c.enabled) getMe().then((m) => alive && setMe(m), () => { });
    });
    return () => {
      alive = false;
    };
  }, []);

  if (!config) return null;
  if (!config.enabled || !me) {
    return (
      <Card className="p-5">
        <SectionHeader title={config.providerName} />
        <p className="text-ink-2">
          Вход через банк выключен на сервере. Чтобы включить, задайте в настройках бэкенда OIDC_ENABLED=true (для демо — ещё
          OIDC_MOCK=true).
        </p>
      </Card>
    );
  }

  const link = async () => {
    setLinking(true);
    try {
      await startOidc('link');
    } catch (e) {
      addToast(errorMessage(e), 'error');
      setLinking(false);
    }
  };

  return (
    <Card className="p-5">
      <SectionHeader
        title={config.providerName}
        action={me.vtbLinked ? <Badge tone="success" icon={<Verified size={12} aria-hidden />}>Привязан</Badge> : undefined}
      />
      {me.vtbLinked ? (
        <>
          <p className="text-ink-2">
            Входите через банк на любом устройстве — откроется ваш аккаунт в семье. Отвязать можно в любой момент.
          </p>
          <Button className="mt-4" variant="ghost" onClick={() => setConfirmUnlink(true)}>
            Отвязать {config.providerName}
          </Button>
        </>
      ) : (
        <>
          <p className="text-ink-2">Привяжите {config.providerName}, чтобы входить через банк на любом устройстве без приглашения.</p>
          <Button className="mt-4" variant="secondary" icon={<Bank size={16} />} loading={linking} onClick={link}>
            Привязать {config.providerName}
          </Button>
        </>
      )}
      <Presence show={confirmUnlink}>
        <ConfirmDialog
          title={`Отвязать ${config.providerName}?`}
          confirmLabel="Отвязать"
          pending={unlink.pending}
          error={unlink.error}
          onCancel={() => setConfirmUnlink(false)}
          onConfirm={async () => {
            const res = await unlink.run();
            if (!res.ok) return;
            setConfirmUnlink(false);
            setMe({ ...me, vtbLinked: false });
            addToast(`${config.providerName} отвязан`, 'info');
          }}
        >
          <p>Войти через банк в этот аккаунт будет нельзя, пока вы не привяжете его снова. Текущая сессия останется.</p>
        </ConfirmDialog>
      </Presence>
    </Card>
  );
}

const THEMES: { value: Theme; label: string }[] = [
  { value: 'light', label: 'Светлая' },
  { value: 'dark', label: 'Тёмная' },
  { value: 'system', label: 'Как в системе' },
];

function AppearanceCard() {
  const theme = useUIStore((s) => s.theme);
  return (
    <Card className="p-5">
      <SectionHeader title="Тема" />
      <fieldset className="flex flex-wrap gap-x-6 gap-y-3">
        <legend className="sr-only">Выберите тему</legend>
        {THEMES.map((t) => (
          <RadioButton key={t.value} name="theme-choice" value={t.value} checked={theme === t.value}
            onChange={() => switchTheme(t.value)}>
            {t.label}
          </RadioButton>
        ))}
      </fieldset>
    </Card>
  );
}

/** Everything that exists only for demonstrating the prototype is grouped and labelled here */
function DemoCard() {
  const family = useFamilyStore((s) => s.family);
  const currentUserId = useFamilyStore((s) => s.currentUserId);
  const addToast = useUIStore((s) => s.addToast);
  const switchUser = useAsyncAction(switchDemoUser);
  if (!family) return null;

  const onSwitch = async (id: string, name: string) => {
    const res = await switchUser.run(id);
    if (res.ok) addToast(`Теперь вы действуете как ${name}`, 'info');
  };

  return (
    <Card className="p-5">
      <SectionHeader
        title="Режим демонстрации"
        subtitle="Демо работает только в этом браузере, данные не уходят на сервер"
      />

      <div>
        <T as="h3" font="Subtitle/Subtitle 2" className="mb-2">Действовать от имени</T>
        <div className="flex flex-wrap gap-2">
          {family.members.map((m) => (
            <ChoiceChip
              key={m.id}
              dimension="m"
              selected={m.id === currentUserId}
              disabled={switchUser.pending}
              onClick={() => m.id !== currentUserId && onSwitch(m.id, m.name)}
            >
              {m.name}
            </ChoiceChip>
          ))}
        </div>
        <p className="text-[13px] text-ink-3 mt-2">
          Данные сохраняются между перезагрузками. При выходе из демо они будут удалены.
        </p>
        {switchUser.error && <p role="alert" className="text-sm text-danger mt-2">{switchUser.error}</p>}
      </div>
    </Card>
  );
}

function LeaveCard() {
  const family = useFamilyStore((s) => s.family);
  const savedFamily = useFamilyStore((s) => s.savedSession?.family ?? null);
  const addToast = useUIStore((s) => s.addToast);
  const setTab = useUIStore((s) => s.setTab);
  const leave = useAsyncAction(leaveFamily);
  const [confirm, setConfirm] = useState(false);
  const demo = family?.isDemo ?? false;
  // In the demo the button only closes the sandbox; the real account is never touched
  const back = demo && savedFamily ? savedFamily.name : null;

  const onLeave = async () => {
    const res = await leave.run();
    if (!res.ok) return;
    setTab('overview');
    addToast(demo ? (back ? `Вы вернулись в «${back}»` : 'Демо закрыто') : 'Вы вышли из семьи', 'info');
  };

  return (
    <div className="px-5 py-3">
      <Button variant="ghost" icon={<LogOut size={16} />} onClick={() => setConfirm(true)}>
        {demo ? 'Выйти из демо' : 'Выйти из семьи'}
      </Button>
      <Presence show={confirm}>
        <ConfirmDialog
          title={demo ? 'Выйти из демо?' : 'Выйти из семьи?'}
          confirmLabel="Выйти"
          tone={demo ? 'primary' : undefined}
          pending={leave.pending}
          error={leave.error}
          onCancel={() => setConfirm(false)}
          onConfirm={onLeave}
        >
          {demo ? (
            <p>
              Демо-семья закроется, изменения в ней не сохранятся.{' '}
              {back ? <>Вы вернётесь в свою семью «{back}».</> : 'Вы вернётесь на начальный экран.'}
            </p>
          ) : (
            <p>
              Вы перестанете видеть общий бюджет «{family?.name}». Чтобы вернуться, понадобится новое приглашение.
            </p>
          )}
        </ConfirmDialog>
      </Presence>
    </div>
  );
}
