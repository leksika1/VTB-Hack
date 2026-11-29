import { useCallback, useEffect, useState } from 'react';
import { errorMessage, loadInitialData, OIDC_CALLBACK_PATH, refreshData, subscribeToChanges, takeOidcIntent, takeReturnInvite } from './api/client';
import { useFamilyStore } from './store/familyStore';
import { useUIStore } from './store/uiStore';
import { AppShell } from './components/layout/AppShell';
import { ModalHost } from './components/layout/ModalHost';
import { Toasts } from './components/ui/Toasts';
import { ErrorState, PageSkeleton } from './components/ui/Feedback';
import { OverviewPage } from './pages/OverviewPage';
import { RecordsPage } from './pages/RecordsPage';
import { CalendarPage } from './pages/CalendarPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { FamilyPage } from './pages/FamilyPage';
import { OnboardingPage } from './pages/OnboardingPage';
import { PrivacyPage } from './pages/PrivacyPage';
import { AuthCallbackPage, type OidcOutcome } from './pages/AuthCallbackPage';
import { WaitingApprovalPage } from './pages/WaitingApprovalPage';
import { buildInviteUrl, readInviteFromUrl } from './components/family/invite';
/** Safety net in case the event stream is cut by a proxy without the client noticing */
const FALLBACK_SYNC_MS = 60_000;

/** Pick up what other family members changed: instantly via the event stream, plus a rare fallback poll */
function useFamilySync(sessionKey: string | null) {
  useEffect(() => {
    if (!sessionKey) return;
    let pending: number | undefined;
    // Several changes in a row → one reload
    const sync = () => {
      window.clearTimeout(pending);
      pending = window.setTimeout(() => refreshData().catch(() => { }), 300);
    };
    const unsubscribe = subscribeToChanges(sync);
    const timer = window.setInterval(() => document.visibilityState === 'visible' && sync(), FALLBACK_SYNC_MS);
    const onVisible = () => document.visibilityState === 'visible' && sync();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      unsubscribe();
      window.clearTimeout(pending);
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [sessionKey]);
}

export default function App() {
  return window.location.pathname === '/privacy' ? <PrivacyPage /> : <MainApp />;
}

function MainApp() {
  const family = useFamilyStore((s) => s.family);
  const storedTab = useUIStore((s) => s.tab);
  const tab = storedTab;
  const dataStatus = useUIStore((s) => s.dataStatus);
  const setDataStatus = useUIStore((s) => s.setDataStatus);
  const [loadError, setLoadError] = useState('');
  // An invite link opened by someone who already has a family still shows the invite screen
  const [invite, setInvite] = useState(readInviteFromUrl);
  const pendingInvite = invite && invite !== family?.inviteCode;
  // The bank returns to /auth/callback; the rest of the app waits until the sign-in is finished
  const [oidcCallback, setOidcCallback] = useState(() => window.location.pathname === OIDC_CALLBACK_PATH);
  const setProfileOpen = useUIStore((s) => s.setProfileOpen);
  const addToast = useUIStore((s) => s.addToast);
  // Keyed by family id: switching family or demo user reconnects the stream with the new token
  const currentUserId = useFamilyStore((s) => s.currentUserId);
  useFamilySync(family && dataStatus === 'ready' ? `${family.id}:${currentUserId}` : null);

  const fetchData = useCallback(() => loadInitialData().then(
    () => setDataStatus('ready'),
    (error: unknown) => {
      setLoadError(errorMessage(error));
      setDataStatus('error');
    }
  ), [setDataStatus]);

  const retry = () => {
    setDataStatus('loading');
    fetchData();
  };

  // Initial status is already 'loading'
  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const onOidcDone = useCallback(
    (outcome: OidcOutcome) => {
      // Back to the invite that was open before going to the bank, otherwise to the start page
      const savedInvite = takeReturnInvite();
      const intent = takeOidcIntent();
      const returnInvite = outcome === 'unlinked' || outcome === 'cancelled' ? savedInvite : null;
      window.history.replaceState(null, '', returnInvite ? buildInviteUrl(returnInvite) : '/');
      setInvite(returnInvite);
      setOidcCallback(false);
      if (outcome === 'cancelled') {
        // fetchData started on mount sets the data status itself; the person lands where they pressed the button
        if (intent === 'link') setProfileOpen(true);
        addToast(intent === 'link' ? 'Привязка ВТБ ID отменена' : 'Вход через ВТБ ID отменён', 'info');
        return;
      }
      setDataStatus('ready');
      const name = useFamilyStore.getState().family?.members.find((m) => m.id === useFamilyStore.getState().currentUserId)?.name;
      if (outcome === 'session') addToast(name ? `Вы вошли как ${name}` : 'Вы вошли через банк');
      if (outcome === 'linked') {
        setProfileOpen(true);
        addToast('ВТБ ID привязан — теперь можно входить через банк');
      }
    },
    [addToast, setDataStatus, setProfileOpen]
  );

  if (oidcCallback) {
    return (
      <>
        <AuthCallbackPage onDone={onOidcDone} />
        <Toasts />
      </>
    );
  }

  if (!family || pendingInvite) {
    return (
      <>
        <OnboardingPage invite={pendingInvite ? invite : null} onInviteDismiss={() => setInvite(null)} />
        <Toasts />
      </>
    );
  }

  if (family.pending) {
    return (
      <>
        <WaitingApprovalPage />
        <Toasts />
      </>
    );
  }

  return (
    <>
      <AppShell>
        {dataStatus === 'loading' && <PageSkeleton />}
        {dataStatus === 'error' && <ErrorState message={loadError} onRetry={retry} />}
        {dataStatus === 'ready' && (
          <div key={tab} className="animate-tab-in">
            {tab === 'overview' && <OverviewPage />}
            {tab === 'records' && <RecordsPage />}
            {tab === 'analytics' && <AnalyticsPage />}
            {tab === 'calendar' && <CalendarPage />}
            {tab === 'family' && <FamilyPage />}
          </div>
        )}
      </AppShell>
      <ModalHost />
      <Toasts />
    </>
  );
}
