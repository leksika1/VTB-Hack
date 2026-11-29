import { useEffect, useRef, useState } from 'react';
import { completeOidc, errorMessage, isStaleOidcState, restartOidc } from '../api/client';
import { BrandMark } from '../components/layout/AppShell';
import { Button } from '../components/ui/Button';
import { Spinner } from '@admiral-ds/react-ui';
import { ServiceErrorOutline } from '@admiral-ds/icons';
import { WelcomeStory } from '../components/layout/WelcomeStory';

/** cancelled — the person declined at the bank; nothing to explain, the app returns to where it was */
export type OidcOutcome = 'session' | 'unlinked' | 'linked' | 'failed' | 'cancelled';

/** state is one-time on the server: the same callback must not be sent twice (StrictMode runs effects twice) */
let inFlight: { state: string; promise: ReturnType<typeof completeOidc> } | null = null;

function finish(code: string, state: string) {
  if (inFlight?.state !== state) inFlight = { state, promise: completeOidc(code, state) };
  return inFlight.promise;
}

/** A stale state (back button, second tab, >10 min on the bank page) restarts the sign-in — once per state, StrictMode included */
let restartInFlight: { state: string; promise: Promise<boolean> } | null = null;

function restart(state: string) {
  if (restartInFlight?.state !== state) restartInFlight = { state, promise: restartOidc() };
  return restartInFlight.promise;
}

/**
 * /auth/callback — the bank returns here with ?code&state (or ?error when the person cancelled).
 * The backend checks everything; this page only passes the code on and routes by the answer.
 */
export function AuthCallbackPage({ onDone }: { onDone: (outcome: OidcOutcome) => void }) {
  const [params] = useState(() => new URLSearchParams(window.location.search));
  const code = params.get('code');
  const state = params.get('state');
  const cancelled = params.get('error') === 'access_denied';
  const [restarting, setRestarting] = useState(false);
  const [error, setError] = useState<string | null>(() =>
    code && state ? null : params.get('error') ? 'Банк не подтвердил вход. Попробуйте ещё раз.' : 'Ссылка входа неполная. Начните вход заново.'
  );

  // A cancel is the person's own choice, not a failure: no error screen in between.
  // Once only: StrictMode runs effects twice, and the second call would lose the invite to return to
  const cancelHandled = useRef(false);
  useEffect(() => {
    if (!cancelled || cancelHandled.current) return;
    cancelHandled.current = true;
    onDone('cancelled');
  }, [cancelled, onDone]);

  useEffect(() => {
    if (!code || !state) return;
    let alive = true;
    finish(code, state).then(
      (outcome) => alive && onDone(outcome),
      (e) => {
        if (!alive) return;
        if (!isStaleOidcState(e)) {
          setError(errorMessage(e));
          return;
        }
        // The bank page was reused after its state was spent: open the bank again instead of a dead end
        setRestarting(true);
        restart(state).then(
          (started) => {
            // started — the browser is already leaving for the bank, keep the spinner
            if (started || !alive) return;
            setRestarting(false);
            setError(errorMessage(e));
          },
          () => {
            if (!alive) return;
            setRestarting(false);
            setError(errorMessage(e));
          }
        );
      }
    );
    return () => {
      alive = false;
    };
  }, [code, state, onDone]);

  if (cancelled) return null;

  return (
    <div className="welcome">
      <header className="welcome-brand"><BrandMark size={36} /><span>Общий план</span></header>
      <main className="welcome-layout">
        <WelcomeStory />
        <section className="welcome-panel text-center">
          {error ? (
            <div role="alert">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-[12px] bg-danger-soft text-danger" aria-hidden>
                <ServiceErrorOutline width={24} height={24} />
              </div>
              <h1 className="text-xl font-semibold text-ink">Не удалось войти через банк</h1>
              <p className="mt-2 text-ink-2">{error}</p>
              <Button className="mt-5" fullWidth size="lg" onClick={() => onDone('failed')}>
                Вернуться в приложение
              </Button>
            </div>
          ) : (
            <div aria-busy="true">
              <div className="flex justify-center"><Spinner dimension="m" /></div>
              <p className="mt-3 text-ink-2">{restarting ? 'Ссылка входа устарела — открываем банк заново…' : 'Завершаем вход через банк…'}</p>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
