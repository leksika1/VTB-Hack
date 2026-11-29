type EmptyIllustrationKind = 'operations' | 'payments' | 'goal';

/** Небольшие собственные иллюстрации для пустых состояний без внешних изображений. */
export function EmptyIllustration({ kind }: { kind: EmptyIllustrationKind }) {
  if (kind === 'operations') {
    return (
      <svg className="empty-illustration" viewBox="0 0 48 48" aria-hidden>
        <path d="M12 9.5h20a4 4 0 0 1 4 4v25l-4-2.5-4 2.5-4-2.5-4 2.5-4-2.5-4 2.5v-29Z"
          fill="var(--surface)" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
        <path d="M18 18h12M18 24h8" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="34.5" cy="12.5" r="5.5" fill="var(--accent)" opacity=".2" />
      </svg>
    );
  }

  if (kind === 'payments') {
    return (
      <svg className="empty-illustration" viewBox="0 0 48 48" aria-hidden>
        <rect x="8" y="12" width="32" height="27" rx="7" fill="var(--surface)" stroke="currentColor" strokeWidth="2" />
        <path d="M8 20h32M16 8v8M32 8v8" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
        <path d="m18 30 4 4 8-9" fill="none" stroke="var(--success)" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  return (
    <svg className="empty-illustration" viewBox="0 0 48 48" aria-hidden>
      <path d="M10 24c0-8.3 6.3-14 14-14s14 5.7 14 14v10a5 5 0 0 1-5 5H15a5 5 0 0 1-5-5V24Z"
        fill="var(--surface)" stroke="currentColor" strokeWidth="2" />
      <path d="M17 16c4.2-3 9.8-3 14 0M18 26h12" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="24" cy="26" r="4.5" fill="var(--accent)" opacity=".22" />
      <path d="M24 23.5v5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
