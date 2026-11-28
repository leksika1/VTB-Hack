import { useEffect, type KeyboardEvent, type ReactNode } from 'react';
import { T } from '@admiral-ds/react-ui';
import { Dashboard, Receipt, BarChart, Users, Calendar, ArrowLeft, Bell } from '../ui/icons';
import { ProfileDropdown } from './ProfileDropdown';
import type { Tab } from '../../types';
import { useUIStore } from '../../store/uiStore';
import { useCurrentUser, useFamilyStore } from '../../store/familyStore';
import { Badge } from '../ui/Misc';
import { Button, IconButton } from '../ui/Button';
import { Card, PageHeader } from '../ui/Card';
import { ProfileSettings } from '../family/ProfileSettings';
import { useMediaQuery } from '../../utils/theme';

const NAV: { tab: Tab; label: string; icon: typeof Users }[] = [
  { tab: 'overview', label: 'Обзор', icon: Dashboard },
  { tab: 'records', label: 'Записи', icon: Receipt },
  { tab: 'analytics', label: 'Аналитика', icon: BarChart },
  { tab: 'calendar', label: 'Календарь', icon: Calendar },
  { tab: 'family', label: 'Семья', icon: Users },
];

export function BrandMark({ size = 36 }: { size?: number }) {
  return (
    <span
      className="product-mark inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
      aria-hidden
    >
      <svg viewBox="0 0 32 32" className="size-full" aria-hidden>
        <circle cx="12" cy="16" r="7" />
        <circle cx="20" cy="16" r="7" />
      </svg>
    </span>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const storedTab = useUIStore((s) => s.tab);
  const setTab = useUIStore((s) => s.setTab);
  const openModal = useUIStore((s) => s.openModal);
  const family = useFamilyStore((s) => s.family);
  const user = useCurrentUser();
  const unreadNotifications = useFamilyStore((s) => s.unreadNotifications);
  const profileOpen = useUIStore((s) => s.profileOpen);
  const profileSection = useUIStore((s) => s.profileSection);
  const setProfileOpen = useUIStore((s) => s.setProfileOpen);
  const mobile = useMediaQuery('(max-width: 1023px)');
  const profilePage = mobile && profileOpen;
  const tab = storedTab;

  // Each section opens from its top instead of inheriting the previous scroll position
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [tab, profilePage]);

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 app-header">
        <div className="app-header-inner mx-auto max-w-7xl flex items-center gap-3">
          <button type="button" onClick={() => setTab('family')} aria-label="Открыть раздел «Семья»"
            className="product-lockup flex min-w-0 items-center gap-3 rounded-xl text-left">
            <BrandMark size={32} />
            <span className="desktop-product-copy min-w-0 leading-tight">
              <T as="span" font="Subtitle/Subtitle 2" className="block whitespace-nowrap">Общий план</T>
              <T as="span" font="Caption/Caption 1" color="Neutral/Neutral 70" className="block max-w-36 truncate" title={family?.name}>
                {family?.name}
              </T>
            </span>
            <span className="mobile-product-copy min-w-0 leading-tight">
              <T as="span" font="Subtitle/Subtitle 2" className="block truncate" title={family?.name}>{family?.name}</T>
              <T as="span" font="Caption/Caption 1" color="Neutral/Neutral 70" className="block truncate">
                Общий план{family?.isDemo && ' · Демо'}
              </T>
            </span>
          </button>

          <SectionNavigation nav={NAV} tab={tab} profilePage={profilePage} onSelect={setTab} />
          <div className="header-actions flex min-w-0 items-center justify-end gap-2">
            {/* Demo data looks real, so the mark stays on every screen size */}
            {family?.isDemo && <span className="desktop-demo-badge shrink-0"><Badge tone="warning">Демо</Badge></span>}

            {user && (
              <span className="relative shrink-0">
                <IconButton label={unreadNotifications > 0
                  ? `Уведомления: ${unreadNotifications} непрочитанных`
                  : 'Уведомления'}
                  className="notification-button !size-11 !rounded-xl"
                  onClick={() => openModal({ type: 'notifications' })}>
                  <Bell size={20} />
                </IconButton>
                {unreadNotifications > 0 && (
                  <span className="pointer-events-none absolute -right-1 -top-1 grid min-w-5 place-items-center rounded-full bg-danger px-1 text-[11px] font-semibold leading-5 text-white"
                    aria-hidden>
                    {unreadNotifications > 99 ? '99+' : unreadNotifications}
                  </span>
                )}
              </span>
            )}
            {user && <ProfileDropdown user={user} mobile={mobile} />}
          </div>
        </div>
      </header>

      <main className="app-main mx-auto max-w-7xl pb-[calc(6.5rem+env(safe-area-inset-bottom))] lg:pb-12">
        <div id="section-content" role="tabpanel" aria-labelledby={`section-${tab}`} hidden={profilePage}>{children}</div>
        {profilePage && (
          <div className="animate-tab-in">
            <PageHeader title="Настройки профиля">
              <Button variant="ghost" size="sm" icon={<ArrowLeft size={16} />} onClick={() => setProfileOpen(false)}>Назад</Button>
            </PageHeader>
            <Card><ProfileSettings focusSection={profileSection} /></Card>
          </div>
        )}
      </main>

    </div>
  );
}

interface SectionNavigationProps {
  nav: typeof NAV;
  tab: Tab;
  profilePage: boolean;
  onSelect: (tab: Tab) => void;
}

function SectionNavigation({ nav, tab, profilePage, onSelect }: SectionNavigationProps) {
  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const nextIndex = event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? nav.length - 1
        : event.key === 'ArrowRight'
          ? (index + 1) % nav.length
          : event.key === 'ArrowLeft'
            ? (index - 1 + nav.length) % nav.length
            : null;
    if (nextIndex === null) return;
    event.preventDefault();
    const next = nav[nextIndex];
    onSelect(next.tab);
    document.getElementById(`section-${next.tab}`)?.focus();
  };

  return (
    <nav aria-label="Разделы" className="section-navigation">
      <div className="section-tabs" role="tablist" aria-label="Разделы приложения">
        {nav.map((item, index) => {
          const Icon = item.icon;
          const active = item.tab === tab && !profilePage;
          return (
            <button key={item.tab} id={`section-${item.tab}`} type="button" role="tab"
              className="section-tab" aria-selected={active} aria-controls="section-content"
              tabIndex={item.tab === tab ? 0 : -1}
              onClick={() => onSelect(item.tab)} onKeyDown={(event) => onTabKeyDown(event, index)}>
              <span className="section-tab-content">
                <Icon size={20} aria-hidden />
                <span>{item.label}</span>
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
