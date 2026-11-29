/**
 * Client of the backend API (backend/app/api, docs/ARCHITECTURE.md).
 * Every write goes to the server; the answer is applied to the local stores so screens update at once.
 * The server owns permissions, validation and idempotency (Idempotency-Key = the form's requestId).
 */
import { budgetKey, useDataStore } from '../store/dataStore';
import { useFamilyStore } from '../store/familyStore';
import { useUIStore } from '../store/uiStore';
import { familyOut } from '../demo/logic';
import { handleLocalDemo } from '../demo/localApi';
import { clearDemoState, getDemoState, hasStoredLocalDemo } from '../demo/storage';
import { LOCAL_DEMO_TOKEN } from '../demo/types';
import { showNewSplitNotifications } from '../notifications/browserNotifications';
import { safeHttpUrl } from '../utils/url';
import { addFamilyCategory, removeFamilyCategory, replaceFamilyCategories } from '../utils/categories';
import { ApiError, SharedAccountShortageError } from './errors';
import type {
  AccountContribution,
  AccountSummary,
  AmountMode,
  Analytics,
  AuditPage,
  AppNotification,
  AutopayCatalog,
  AutopayType,
  CalendarData,
  Expense,
  ExpenseCategory,
  ExpenseSource,
  Family,
  Goal,
  InviteLink,
  InvitePreview,
  Me,
  MonthlyBudget,
  Payment,
  PaymentDetails,
  PaymentMethod,
  ProviderCategory,
  RecurrenceEndMode,
  RecurrenceFrequency,
  RecurrenceUnit,
  Role,
  SplitMode,
} from '../types';

export { ApiError, SharedAccountShortageError } from './errors';

const NETWORK_ERROR = 'Не удалось связаться с сервером. Проверьте подключение и попробуйте ещё раз.';
const SESSION_EXPIRED = 'Сессия истекла. Откройте приложение заново.';
const REQUEST_TIMEOUT = 'Сервер не ответил вовремя. Попробуйте ещё раз.';
const REQUEST_TIMEOUT_MS = 20_000;

/** Empty — same origin: /api is proxied by vite in dev and by nginx in the container */
const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
const API_ORIGIN = new URL(API_BASE || window.location.origin, window.location.origin).origin;
const REQUEST_CREDENTIALS: RequestCredentials = API_ORIGIN === window.location.origin ? 'same-origin' : 'include';
const dataChangeListeners = new Set<() => void>();
const pendingMutationKeys = new Map<string, string>();
let sessionEpoch = 0;

/** Рассылает хукам события существующего realtime-соединения и успешных изменений. */
export function subscribeToDataChanges(listener: () => void): () => void {
  dataChangeListeners.add(listener);
  return () => dataChangeListeners.delete(listener);
}

function notifyDataChanged() {
  for (const listener of dataChangeListeners) listener();
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  requestId?: string;
  /** Requests made before there is a session (create, join, demo) */
  anonymous?: boolean;
  /** Только для одноразового переноса старой сессии из localStorage в HttpOnly-cookie. */
  bearerToken?: string;
}

async function request<T>(
  path: string,
  { method = 'GET', body, requestId, anonymous, bearerToken }: RequestOptions = {},
): Promise<T> {
  const session = useFamilyStore.getState();
  if (!bearerToken && session.hasSession && session.family?.isDemo) {
    const data = await handleLocalDemo(method, path, body);
    if (method !== 'GET') notifyDataChanged();
    return data as T;
  }
  if (!anonymous && !session.hasSession && !bearerToken) throw new ApiError(SESSION_EXPIRED, undefined, 401);
  const serializedBody = body === undefined ? undefined : JSON.stringify(body);
  let automaticKeySignature: string | null = null;
  let idempotencyKey = requestId;
  if (method !== 'GET' && !idempotencyKey) {
    automaticKeySignature = `${sessionEpoch}:${method}:${path}:${serializedBody ?? ''}`;
    idempotencyKey = pendingMutationKeys.get(automaticKeySignature) ?? crypto.randomUUID();
    pendingMutationKeys.set(automaticKeySignature, idempotencyKey);
  }

  const headers: Record<string, string> = { 'X-Requested-With': 'common-plan' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/api${path}`, {
      method,
      headers,
      body: serializedBody,
      credentials: REQUEST_CREDENTIALS,
      signal: controller.signal,
    });
  } catch {
    throw new ApiError(controller.signal.aborted ? REQUEST_TIMEOUT : NETWORK_ERROR);
  } finally {
    window.clearTimeout(timeout);
  }
  if (automaticKeySignature) pendingMutationKeys.delete(automaticKeySignature);

  if (response.status === 204) {
    if (method !== 'GET') notifyDataChanged();
    return undefined as T;
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && !anonymous) clearSession();
    const error = parseErrorBody(data);
    if (error) throw new ApiError(error.message, error.field, response.status, error.code);
    throw new ApiError(statusErrorMessage(response.status), undefined, response.status);
  }
  if (method !== 'GET') notifyDataChanged();
  return data as T;
}

function parseErrorBody(data: unknown): { message: string; field?: string; code?: string } | null {
  if (typeof data !== 'object' || data === null || !('error' in data)) return null;
  const error = data.error;
  if (typeof error !== 'object' || error === null || !('message' in error) || typeof error.message !== 'string') return null;
  return {
    message: error.message,
    field: 'field' in error && typeof error.field === 'string' ? error.field : undefined,
    code: 'code' in error && typeof error.code === 'string' ? error.code : undefined,
  };
}

function statusErrorMessage(status: number): string {
  if (status === 401) return SESSION_EXPIRED;
  if (status === 403) return 'Недостаточно прав для этого действия.';
  if (status === 404) return 'Запрошенные данные не найдены.';
  if (status === 409) return 'Данные уже изменились. Обновите страницу и попробуйте ещё раз.';
  if (status === 413) return 'Файл или запрос слишком большой.';
  if (status === 422) return 'Проверьте заполненные поля.';
  if (status === 429) return 'Слишком много запросов. Подождите и попробуйте ещё раз.';
  if (status >= 500) return 'Сервер временно недоступен. Попробуйте ещё раз.';
  return 'Не удалось выполнить запрос. Попробуйте ещё раз.';
}

/* ── Session ── */

interface SessionResponse {
  token: string;
  currentUserId: string;
  family: Family;
  loginId?: string | null;
}

interface StateResponse {
  accountContributions?: AccountContribution[];
  family: Family;
  currentUserId: string;
  unreadNotifications: number;
  budgets: MonthlyBudget[];
  expenses: Expense[];
  payments: Payment[];
}

function clearSession() {
  const { family, savedSession } = useFamilyStore.getState();
  sessionEpoch += 1;
  pendingMutationKeys.clear();
  resetDataState();
  // The demo copy was left or has expired: back to the real account that was open before it
  if (family?.isDemo && savedSession) {
    useFamilyStore.setState({ ...savedSession, hasSession: true, legacyToken: null, savedSession: null });
    refreshData().catch(() => {});
    return;
  }
  useFamilyStore.setState({
    family: null,
    currentUserId: null,
    hasSession: false,
    legacyToken: null,
    unreadNotifications: 0,
    savedSession: null,
  });
}

function resetDataState() {
  useDataStore.setState({ budgets: {}, expenses: [], payments: [], goals: [], accountContributions: [] });
}

function applyState(state: StateResponse) {
  useFamilyStore.setState({
    family: state.family,
    currentUserId: state.currentUserId,
    unreadNotifications: state.unreadNotifications,
  });
  useDataStore.setState({
    budgets: Object.fromEntries(state.budgets.map((b) => [budgetKey(b.familyId, b.monthKey), b])),
    expenses: state.expenses,
    payments: state.payments,
    accountContributions: state.accountContributions ?? [],
  });
}

/** Pending members can read /state only. */
async function loadState(): Promise<void> {
  const epoch = sessionEpoch;
  const state = await request<StateResponse>('/state');
  if (sessionEpoch !== epoch) return;
  const goals = state.family.pending ? [] : await request<Goal[]>('/goals');
  if (sessionEpoch !== epoch) return;
  await loadCategoryCatalog(!state.family.pending);
  if (sessionEpoch !== epoch) return;
  applyState(state);
  useDataStore.setState({ goals });
}

async function startSession({ family, currentUserId, loginId }: SessionResponse): Promise<Family> {
  sessionEpoch += 1;
  pendingMutationKeys.clear();
  resetDataState();
  useFamilyStore.setState({
    hasSession: true,
    legacyToken: null,
    family,
    currentUserId,
    unreadNotifications: 0,
  });
  await loadState();
  if (loginId) useUIStore.getState().addToast(`Сохраните личный ID для входа: ${loginId}`, 'info');
  return family;
}

/* ── Bootstrap ── */

async function migrateLegacySession(): Promise<void> {
  const legacyToken = useFamilyStore.getState().legacyToken;
  if (!legacyToken) return;
  try {
    await request<void>('/auth/session/cookie', { method: 'POST', anonymous: true, bearerToken: legacyToken });
    useFamilyStore.setState({ hasSession: true, legacyToken: null });
  } catch {
    const current = useFamilyStore.getState();
    if (current.family?.isDemo) {
      useFamilyStore.setState({ legacyToken: null, savedSession: null });
    } else {
      clearSession();
    }
  }
}

/** Loads everything of the family. Without a session there is nothing to load — onboarding is shown. */
export async function loadInitialData(): Promise<void> {
  await migrateLegacySession();
  const current = useFamilyStore.getState();
  if (current.family?.isDemo || (!current.hasSession && hasStoredLocalDemo())) {
    const state = getDemoState();
    await startSession({ token: LOCAL_DEMO_TOKEN, family: familyOut(state), currentUserId: state.currentUserId });
    return;
  }
  if (!useFamilyStore.getState().hasSession) {
    clearSession();
    return;
  }
  try {
    await loadState();
  } catch (e) {
    // The session is gone (member left, family deleted) — back to onboarding instead of an error screen
    if (e instanceof ApiError && e.status === 401) return;
    throw e;
  }
}

/** Silent refresh to pick up changes made by other family members */
export async function refreshData(): Promise<void> {
  if (!useFamilyStore.getState().hasSession) return;
  await loadState();
}

/**
 * Live updates: GET /api/events (Server-Sent Events) says «family data changed», then we reload /state.
 * Поток читается через fetch с session cookie и теми же credentials, что обычные запросы.
 * Reconnects with a growing delay; after every (re)connect the state is reloaded to catch missed events.
 * Returns a function that stops the subscription.
 */
export function subscribeToChanges(onChange: () => void): () => void {
  if (useFamilyStore.getState().family?.isDemo) {
    return subscribeToDataChanges(onChange);
  }
  let stopped = false;
  let controller: AbortController | null = null;
  let retryDelay = 1000;

  const connect = async () => {
    while (!stopped) {
      if (!useFamilyStore.getState().hasSession) return;
      controller = new AbortController();
      try {
        const response = await fetch(`${API_BASE}/api/events`, {
          headers: { 'X-Requested-With': 'common-plan' },
          credentials: REQUEST_CREDENTIALS,
          signal: controller.signal,
        });
        if (response.status === 401) {
          clearSession();
          return;
        }
        if (!response.ok || !response.body) throw new Error(`events: ${response.status}`);
        retryDelay = 1000;
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          const messages = buffer.split('\n\n');
          buffer = messages.pop() ?? '';
          // «ready» after a reconnect and «changed» both mean: reload the state
          if (messages.some((m) => /^event: (changed|ready)$/m.test(m))) {
            notifyDataChanged();
            onChange();
          }
        }
      } catch {
        if (stopped) return;
      }
      await new Promise((r) => setTimeout(r, retryDelay));
      retryDelay = Math.min(retryDelay * 2, 30_000);
    }
  };

  connect();
  return () => {
    stopped = true;
    controller?.abort();
  };
}

/* ── Family ── */

export async function createFamily(familyName: string, userName: string, pdConsent: boolean, requestId: string): Promise<Family> {
  const session = await withLinkToken((oidcLinkToken) =>
    request<SessionResponse>('/families', {
      method: 'POST',
      body: { familyName, userName, pdConsent, oidcLinkToken },
      requestId,
      anonymous: true,
    })
  );
  return startSession(session);
}

export async function loginById(loginId: string): Promise<Family> {
  const session = await request<SessionResponse>('/auth/login', {
    method: 'POST', body: { loginId: loginId.trim().toUpperCase() }, anonymous: true,
  });
  return startSession(session);
}

/** What the invited person sees before joining: family name, members and owner-approval requirement. */
export async function getInvitePreview(code: string): Promise<InvitePreview> {
  const normalized = normalizeInviteCode(code);
  return request<InvitePreview>(`/invites/${normalized}`, { anonymous: true });
}

function normalizeInviteCode(code: string): string {
  const normalized = code.trim().toUpperCase();
  // 6 characters: family code; 16: invite link. Both require owner approval.
  if (!/^[A-Z0-9]{6}([A-Z0-9]{10})?$/.test(normalized)) {
    throw new ApiError('Код — 6 латинских букв и цифр, код из ссылки — 16', 'code');
  }
  return normalized;
}

/** Join by a family code or invite link. The new member always waits for owner approval. */
export async function joinFamily(code: string, userName: string, pdConsent: boolean, requestId: string): Promise<Family> {
  const normalized = normalizeInviteCode(code);
  const session = await withLinkToken((oidcLinkToken) =>
    request<SessionResponse>(`/invites/${normalized}/join`, {
      method: 'POST',
      body: { userName, pdConsent, oidcLinkToken },
      requestId,
      anonymous: true,
    })
  );
  return startSession(session);
}

/** Локальная демо-семья: данные остаются в этом браузере, реальная сессия откладывается до выхода. */
export async function startDemo(): Promise<Family> {
  const { hasSession, family, currentUserId, unreadNotifications } = useFamilyStore.getState();
  if (hasSession && family && !family.isDemo) {
    useFamilyStore.setState({ savedSession: { family, currentUserId, unreadNotifications } });
  }
  const state = getDemoState();
  return startSession({ token: LOCAL_DEMO_TOKEN, family: familyOut(state), currentUserId: state.currentUserId });
}

/** Закрыть локальное демо, стереть его данные и вернуть реальную сессию, если она была. */
export async function exitDemo(): Promise<void> {
  clearDemoState();
  clearSession();
}

export async function leaveFamily(): Promise<void> {
  if (useFamilyStore.getState().family?.isDemo) return exitDemo();
  await request<void>('/family/leave', { method: 'POST' });
  clearSession();
}

/** End the session on this device without removing the participant from the family. */
export async function signOut(): Promise<void> {
  if (useFamilyStore.getState().family?.isDemo) return exitDemo();
  try {
    await request<void>('/auth/logout', { method: 'POST' });
  } catch {
    // Logout on this device must still work while the server is unavailable.
  } finally {
    clearSession();
  }
}

/** Demo only: act as another member of the demo family */
export async function switchDemoUser(userId: string): Promise<void> {
  const session = await request<SessionResponse>('/family/switch-user', { method: 'POST', body: { userId } });
  await startSession(session);
  scheduleSplitNotificationCheck();
}

/** Re-read the family: used while waiting for approval */
export async function reloadState(): Promise<void> {
  await loadState();
}

/* ── Members and invites ── */

/** Invite link: whoever opens it creates a request for the owner. The code is shown only now. */
export async function createInviteLink(role: Role): Promise<InviteLink> {
  return request<InviteLink>('/family/invite-links', { method: 'POST', body: { role } });
}

export async function approveMember(memberId: string): Promise<void> {
  const family = await request<Family>(`/family/members/${memberId}/approve`, { method: 'POST' });
  useFamilyStore.setState({ family });
}

export async function rejectMember(memberId: string): Promise<void> {
  await request<void>(`/family/members/${memberId}/reject`, { method: 'POST' });
  useFamilyStore.setState((s) => s.family ? {
    family: { ...s.family, pendingMembers: s.family.pendingMembers?.filter((m) => m.id !== memberId) },
  } : s);
}

/** Decline a join request (or remove a member) */
export async function removeMember(memberId: string): Promise<void> {
  await request<void>(`/family/members/${memberId}`, { method: 'DELETE' });
  useFamilyStore.setState((s) =>
    s.family
      ? {
          family: {
            ...s.family,
            members: s.family.members.filter((m) => m.id !== memberId),
            pendingMembers: s.family.pendingMembers?.filter((m) => m.id !== memberId),
          },
        }
      : s
  );
}

/* ── VTB ID (OpenID Connect, docs/FEATURES.md §11) ── */

export interface OidcConfig {
  enabled: boolean;
  providerName: string;
}

export interface LegalInfo {
  operatorName: string;
  operatorContact: string;
  policyVersion: string;
}

export function getLegalInfo(): Promise<LegalInfo> {
  return request<LegalInfo>('/legal', { anonymous: true });
}

type OidcCallbackResponse =
  | { status: 'session'; session: SessionResponse; linkToken: null }
  | { status: 'unlinked'; session: null; linkToken: string }
  | { status: 'linked'; session: null; linkToken: null };

/** The page the bank returns to. It must be listed in OIDC_REDIRECT_URIS on the backend */
export const OIDC_CALLBACK_PATH = '/auth/callback';
const LINK_TOKEN_KEY = 'fb-oidc-link';
/** linkToken lives 10 minutes on the server */
const LINK_TOKEN_TTL_MS = 10 * 60_000;
const RETURN_INVITE_KEY = 'fb-oidc-invite';
const INTENT_KEY = 'fb-oidc-intent';
/** Set while an automatic restart after a stale state is under way: a second stale state in a row is shown as an error */
const RESTART_KEY = 'fb-oidc-restarted';

let oidcConfig: Promise<OidcConfig> | null = null;

/** Whether «Войти через ВТБ ID» is available. Cached: the setting does not change while the page is open */
export function getOidcConfig(): Promise<OidcConfig> {
  oidcConfig ??= request<OidcConfig>('/auth/oidc/config', { anonymous: true }).catch(() => {
    oidcConfig = null;
    return { enabled: false, providerName: 'ВТБ ID' };
  });
  return oidcConfig;
}

/**
 * Go to the bank. login — sign in (or get a linkToken for a new member); link — attach VTB ID to the current member.
 * An invite that was open is remembered, so after the bank the person lands on the same invite.
 */
export async function startOidc(intent: 'login' | 'link', inviteCode?: string | null): Promise<void> {
  const { authorizationUrl } = await request<{ authorizationUrl: string }>('/auth/oidc/start', {
    method: 'POST',
    body: { intent, redirectUri: `${window.location.origin}${OIDC_CALLBACK_PATH}` },
    anonymous: intent === 'login',
  });
  const target = safeHttpUrl(authorizationUrl, window.location.href);
  if (!target) throw new ApiError('Сервер вернул небезопасный адрес входа. Обратитесь в поддержку.');
  try {
    if (inviteCode) sessionStorage.setItem(RETURN_INVITE_KEY, inviteCode);
    else sessionStorage.removeItem(RETURN_INVITE_KEY);
    sessionStorage.setItem(INTENT_KEY, intent);
  } catch {
    /* storage is unavailable — the invite will have to be opened again */
  }
  window.location.assign(target);
}

/** Invite code that was open before going to the bank (read once) */
export function takeReturnInvite(): string | null {
  try {
    const code = sessionStorage.getItem(RETURN_INVITE_KEY);
    sessionStorage.removeItem(RETURN_INVITE_KEY);
    return code;
  } catch {
    return null;
  }
}

/** Why the bank was opened: a cancelled link returns to the «Семья» tab it was started from (read once) */
export function takeOidcIntent(): 'login' | 'link' {
  try {
    const intent = sessionStorage.getItem(INTENT_KEY);
    sessionStorage.removeItem(INTENT_KEY);
    sessionStorage.removeItem(RESTART_KEY); // the sign-in is over one way or another: the next stale state may restart again
    return intent === 'link' ? 'link' : 'login';
  } catch {
    return 'login';
  }
}

/** The callback was rejected because its state was already used or expired (back button, a second tab, >10 min) */
export function isStaleOidcState(e: unknown): boolean {
  return e instanceof ApiError && e.field === 'state';
}

/**
 * Open the bank again with a fresh state and the same intent and invite as before. Once in a row:
 * returns false (and resets the guard) when the previous callback was already a restart, so the caller shows the error.
 * Throws when the bank cannot be opened (e.g. link without a session).
 */
export async function restartOidc(): Promise<boolean> {
  let intent: 'login' | 'link' = 'login';
  let invite: string | null = null;
  try {
    if (sessionStorage.getItem(RESTART_KEY)) {
      sessionStorage.removeItem(RESTART_KEY);
      return false;
    }
    intent = sessionStorage.getItem(INTENT_KEY) === 'link' ? 'link' : 'login';
    invite = sessionStorage.getItem(RETURN_INVITE_KEY);
    sessionStorage.setItem(RESTART_KEY, '1');
  } catch {
    return false; // without storage the loop guard does not work — do not restart at all
  }
  try {
    await startOidc(intent, invite);
  } catch (e) {
    try {
      sessionStorage.removeItem(RESTART_KEY);
    } catch {
      /* nothing to clear */
    }
    throw e;
  }
  return true;
}

/** Finish the bank sign-in on /auth/callback */
export async function completeOidc(code: string, state: string): Promise<OidcCallbackResponse['status']> {
  const result = await request<OidcCallbackResponse>('/auth/oidc/callback', {
    method: 'POST',
    body: { code, state },
    anonymous: true,
  });
  if (result.status === 'session') await startSession(result.session);
  if (result.status === 'unlinked') saveLinkToken(result.linkToken);
  return result.status;
}

function saveLinkToken(token: string) {
  try {
    sessionStorage.setItem(LINK_TOKEN_KEY, JSON.stringify({ token, expiresAt: Date.now() + LINK_TOKEN_TTL_MS }));
  } catch {
    /* without storage the new member is simply not linked */
  }
}

/** A VTB ID confirmed by the bank but not linked to anyone yet: it is attached to the family member created next */
export function getLinkToken(): string | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(LINK_TOKEN_KEY) ?? 'null') as { token: string; expiresAt: number } | null;
    if (saved && saved.expiresAt > Date.now()) return saved.token;
  } catch {
    /* broken value — treat as absent */
  }
  clearLinkToken();
  return null;
}

export function clearLinkToken() {
  try {
    sessionStorage.removeItem(LINK_TOKEN_KEY);
  } catch {
    /* nothing to clear */
  }
}

/** Send the pending linkToken with create/join; it is one-time, so it is dropped after success or when stale */
async function withLinkToken<T>(send: (oidcLinkToken: string | undefined) => Promise<T>): Promise<T> {
  const token = getLinkToken() ?? undefined;
  try {
    const result = await send(token);
    if (token) clearLinkToken();
    return result;
  } catch (e) {
    if (e instanceof ApiError && e.field === 'oidcLinkToken') clearLinkToken();
    throw e;
  }
}

export async function getMe(): Promise<Me> {
  return request<Me>('/me');
}

export async function downloadMyData(): Promise<void> {
  const data = await request<Record<string, unknown>>('/me/export');
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `common-plan-data-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export async function deleteMyData(): Promise<void> {
  await request<void>('/me', { method: 'DELETE' });
  if (useFamilyStore.getState().family?.isDemo) clearDemoState();
  clearSession();
}

export async function getFamilyAudit(cursor?: string | null): Promise<AuditPage> {
  const query = new URLSearchParams({ limit: '20' });
  if (cursor) query.set('cursor', cursor);
  return request<AuditPage>(`/family/audit?${query}`);
}

export async function unlinkOidc(): Promise<void> {
  await request<void>('/me/oidc', { method: 'DELETE' });
}

/* ── Budget ── */

export interface BudgetInput {
  monthKey: string;
  totalAmount: number;
  categoryPlans: Record<ExpenseCategory, number>;
}

export async function saveBudget(input: BudgetInput, requestId: string): Promise<MonthlyBudget> {
  const budget = await request<MonthlyBudget>(`/budgets/${input.monthKey}`, {
    method: 'PUT',
    body: { totalAmount: input.totalAmount, categoryPlans: input.categoryPlans },
    requestId,
  });
  useDataStore.setState((s) => ({ budgets: { ...s.budgets, [budgetKey(budget.familyId, budget.monthKey)]: budget } }));
  return budget;
}

/* ── Рассчитанные сервером данные v2 ── */

export function getAccountSummary(month: string): Promise<AccountSummary> {
  return request<AccountSummary>(`/account/summary?${new URLSearchParams({ month })}`);
}

export function getAnalytics(month: string, months = 6): Promise<Analytics> {
  return request<Analytics>(`/analytics?${new URLSearchParams({ month, months: String(months) })}`);
}

export function getCalendar(month: string): Promise<CalendarData> {
  return request<CalendarData>(`/calendar?${new URLSearchParams({ month })}`);
}

export function getAutopayCatalog(): Promise<AutopayCatalog> {
  return request<AutopayCatalog>('/payments/autopay-catalog');
}

export function getPaymentDetails(id: string): Promise<Payment> {
  return request<Payment>(`/payments/${encodeURIComponent(id)}`);
}

export interface PurchaseImport {
  id: string;
  rows: { id: string; date: string | null; amount: number | null; description: string;
    suggestedCategory: ExpenseCategory; duplicate: boolean; error: string | null; expenseId: string | null }[];
}

export function previewPersonalPurchases(filename: string, content: string): Promise<PurchaseImport> {
  return request('/imports', { method: 'POST', body: { filename, content } });
}

export function previewCardPurchases(month: string, requestId: string): Promise<PurchaseImport> {
  return request('/imports/card', { method: 'POST', body: { month }, requestId });
}

export function discardPersonalPurchases(id: string): Promise<void> {
  return request(`/imports/${id}`, { method: 'DELETE' });
}

export async function confirmPersonalPurchases(batch: PurchaseImport, selected: string[], split: boolean): Promise<number> {
  const selectedIds = new Set(selected);
  const rows = batch.rows.map((row) => ({
    id: row.id, include: selectedIds.has(row.id), accountMode: split ? 'personal_split' : 'outside',
  }));
  const result = await request<{ imported: number }>(`/imports/${batch.id}/confirm`, {
    method: 'POST', body: { rows },
  });
  await refreshData().catch(() => {});
  return result.imported;
}

export async function contributeToAccount(amount: number, requestId: string): Promise<AccountContribution> {
  const familyId = useFamilyStore.getState().family?.id;
  const contribution = await request<AccountContribution>('/account/contributions', {
    method: 'POST', body: { amount }, requestId,
  });
  if (useFamilyStore.getState().family?.id === familyId) {
    useDataStore.setState((s) => ({
      accountContributions: [contribution, ...s.accountContributions.filter((item) => item.id !== contribution.id)],
    }));
  }
  return contribution;
}

/* ── Expenses ── */

export interface ExpenseInput {
  id?: string;
  title: string;
  amount: number;
  category: ExpenseCategory;
  date: string;
  source?: ExpenseSource;
  splitMode?: SplitMode;
  splitMembers?: string[] | null;
  splitShares?: Record<string, number> | null;
  /** Who paid; omitted — the author (new) or unchanged (edit) */
  paidBy?: string;
}

export async function saveExpense(input: ExpenseInput, requestId: string): Promise<Expense> {
  const { id, ...body } = input;
  const expense = await request<Expense>(id ? `/expenses/${id}` : '/expenses', {
    method: id ? 'PUT' : 'POST', body, requestId,
  });
  if (useFamilyStore.getState().family?.id === expense.familyId) {
    useDataStore.setState((state) => ({ expenses: [expense, ...state.expenses.filter((item) => item.id !== expense.id)] }));
  }
  return expense;
}

export async function deleteExpense(id: string): Promise<void> {
  await request<void>(`/expenses/${id}`, { method: 'DELETE' });
  useDataStore.setState((s) => {
    const expense = s.expenses.find((e) => e.id === id);
    return {
      expenses: s.expenses.filter((e) => e.id !== id),
      // An expense created from a payment: the payment goes back to «Предстоит»
      payments: expense?.paymentId
        ? s.payments.map((p) => (p.id === expense.paymentId ? { ...p, status: 'upcoming', expenseId: undefined } : p))
        : s.payments,
    };
  });
}

/* ── Mandatory payments ── */

export interface PaymentInput {
  id?: string;
  title: string;
  amount: number;
  category: ExpenseCategory;
  dueDate: string;
  amountMode: AmountMode;
  recurrence: RecurrenceFrequency;
  interval?: number;
  intervalUnit?: RecurrenceUnit | null;
  endMode?: RecurrenceEndMode;
  endDate?: string | null;
  occurrences?: number | null;
  splitMode: SplitMode;
  splitMembers?: string[] | null;
  splitShares?: Record<string, number> | null;
  /** Для старых платежей без реквизитов не передаётся; выбранный v2-способ всегда приходит со своими полями. */
  paymentMethod?: PaymentMethod;
  autopayType?: AutopayType | null;
  providerCategory?: ProviderCategory | null;
  providerName?: string | null;
  providerIdentifier?: string | null;
  limitAmount?: number | null;
  paymentDetails?: PaymentDetails | null;
}

export async function savePayment(input: PaymentInput, requestId: string): Promise<Payment> {
  const { id, ...body } = input;
  const wasRecurring = id ? useDataStore.getState().payments.find((p) => p.id === id)?.recurring : false;
  let saved: Payment;
  if (id) {
    saved = await request<Payment>(`/payments/${id}`, { method: 'PUT', body, requestId });
    useDataStore.setState((s) => ({ payments: s.payments.map((p) => (p.id === saved.id ? saved : p)) }));
  } else {
    saved = await request<Payment>('/payments', { method: 'POST', body, requestId });
    useDataStore.setState((s) => ({ payments: [...s.payments.filter((p) => p.id !== saved.id), saved] }));
  }
  // Starting or stopping a series changes other months on the server (it creates next month's payment)
  if (Boolean(wasRecurring) !== (input.recurrence !== 'once')) await refreshData().catch(() => {});
  return saved;
}

export async function deletePayment(id: string): Promise<void> {
  await request<void>(`/payments/${id}`, { method: 'DELETE' });
  useDataStore.setState((s) => ({ payments: s.payments.filter((p) => p.id !== id) }));
}

/**
 * Paid → the payment stops being a reserve and becomes an actual expense (counted once).
 * Unpaid → the linked expense is removed and the amount is reserved again.
 */
export async function setPaymentPaid(id: string, paid: boolean, fromSharedAccount = false): Promise<Expense | null> {
  const result = await request<{ payment: Payment; expense: Expense | null }>(`/payments/${id}/paid`, {
    method: 'POST',
    body: { paid, recordToday: paid, fromSharedAccount },
  });
  return applyPaymentResult(id, paid, result);
}

/** Оплатить с общего счёта; при нехватке ошибка содержит числовую сумму дефицита. */
export async function payPayment(id: string): Promise<Expense | null> {
  try {
    const result = await request<{ payment: Payment; expense: Expense | null }>(`/payments/${id}/pay`, {
      method: 'POST',
    });
    return applyPaymentResult(id, true, result);
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) {
      const match = error.message.match(/не хватает\s+([\d\s]+(?:[,.]\d+)?)\s*₽/i);
      const shortage = match ? Number(match[1].replace(/\s/g, '').replace(',', '.')) : Number.NaN;
      if (Number.isFinite(shortage)) throw new SharedAccountShortageError(shortage);
    }
    throw error;
  }
}

/** Эмуляция выставленного поставщиком счёта. */
export async function issuePaymentInvoice(id: string, amount: number): Promise<Payment> {
  const payment = await request<Payment>(`/payments/${id}/invoice`, {
    method: 'POST', body: { amount },
  });
  useDataStore.setState((s) => ({ payments: s.payments.map((item) => (item.id === payment.id ? payment : item)) }));
  if (payment.status === 'paid') await refreshData().catch(() => {});
  return payment;
}

function applyPaymentResult(
  id: string,
  paid: boolean,
  result: { payment: Payment; expense: Expense | null },
): Expense | null {
  if (useFamilyStore.getState().family?.id !== result.payment.familyId) return result.expense;
  useDataStore.setState((s) => {
    let expenses = s.expenses;
    if (!paid) expenses = expenses.filter((item) => item.paymentId !== id);
    if (result.expense && !expenses.some((item) => item.id === result.expense?.id)) {
      expenses = [result.expense, ...expenses];
    }
    return { expenses, payments: s.payments.map((p) => (p.id === id ? result.payment : p)) };
  });
  return result.expense;
}

/** Copy all payments of the previous month into this one as upcoming. Returns how many were added. */
export async function copyPaymentsFromPreviousMonth(monthKey: string): Promise<number> {
  const result = await request<{ added: number; payments: Payment[] }>('/payments/copy-previous-month', {
    method: 'POST',
    body: { monthKey },
  });
  useDataStore.setState((s) => ({ payments: [...s.payments, ...result.payments] }));
  return result.added;
}

/* ── Savings goals (§4) ── */

export interface GoalInput {
  id?: string;
  title: string;
  target: number;
  deadline: string | null;
}

function putGoal(goal: Goal) {
  useDataStore.setState((s) => ({
    goals: s.goals.some((g) => g.id === goal.id) ? s.goals.map((g) => (g.id === goal.id ? goal : g)) : [...s.goals, goal],
  }));
}

export async function saveGoal(input: GoalInput, requestId: string): Promise<Goal> {
  const body = { title: input.title, target: input.target, deadline: input.deadline };
  const goal = input.id
    ? await request<Goal>(`/goals/${input.id}`, { method: 'PUT', body, requestId })
    : await request<Goal>('/goals', { method: 'POST', body, requestId });
  putGoal(goal);
  return goal;
}

export async function archiveGoal(id: string): Promise<Goal> {
  const goal = await request<Goal>(`/goals/${id}/archive`, { method: 'POST' });
  putGoal(goal);
  return goal;
}

/** Only a goal without contributions can be deleted; otherwise the server answers 409 and it can be archived */
export async function deleteGoal(id: string): Promise<void> {
  await request<void>(`/goals/${id}`, { method: 'DELETE' });
  useDataStore.setState((s) => ({ goals: s.goals.filter((g) => g.id !== id) }));
}

/** A contribution also tops up the shared account. */
export async function contributeToGoal(id: string, amount: number, requestId: string): Promise<Goal> {
  const { goal, accountContribution } = await request<{ goal: Goal; accountContribution?: AccountContribution | null }>(
    `/goals/${id}/contributions`, { method: 'POST', body: { amount }, requestId },
  );
  if (useFamilyStore.getState().family?.id !== goal.familyId) return goal;
  putGoal(goal);
  if (accountContribution) {
    useDataStore.setState((s) => ({
      accountContributions: [accountContribution, ...s.accountContributions.filter((item) => item.id !== accountContribution.id)],
    }));
  } else {
    await refreshData().catch(() => {});
  }
  return goal;
}

/* ── Notifications (§9) ── */

export async function listNotifications(): Promise<AppNotification[]> {
  const items = await request<AppNotification[]>('/notifications');
  return items.filter((item) => item.kind !== 'request_created' && item.kind !== 'request_decided');
}

export async function markNotificationsRead(): Promise<void> {
  await request<void>('/notifications/read-all', { method: 'POST' });
  useFamilyStore.setState({ unreadNotifications: 0 });
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return 'Что-то пошло не так. Попробуйте ещё раз.';
}

/* ── Поток D: автопополнение и настройки уведомлений ── */

export function getAutoTopups(): Promise<import('../types').AutoTopupRule[]> {
  return request('/account/auto-topups');
}

export function createAutoTopup(input: import('../types').AutoTopupInput): Promise<import('../types').AutoTopupRule> {
  return request('/account/auto-topups', { method: 'POST', body: input });
}

export function updateAutoTopup(
  id: string,
  input: Partial<import('../types').AutoTopupInput>,
): Promise<import('../types').AutoTopupRule> {
  return request(`/account/auto-topups/${encodeURIComponent(id)}`, { method: 'PATCH', body: input });
}

export function deleteAutoTopup(id: string): Promise<void> {
  return request(`/account/auto-topups/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function getPreferences(): Promise<import('../types').UserPreferences> {
  return request('/me/preferences');
}

export function updatePreferences(
  input: Partial<import('../types').UserPreferences>,
): Promise<import('../types').UserPreferences> {
  return request('/me/preferences', { method: 'PATCH', body: input });
}

let splitNotificationCheck: Promise<void> | null = null;

function scheduleSplitNotificationCheck(): void {
  if (!useFamilyStore.getState().hasSession || splitNotificationCheck) return;
  splitNotificationCheck = listNotifications().then(showNewSplitNotifications).catch(() => {
    // Уведомление дополняет синхронизацию данных и не должно ломать основной сценарий.
  }).finally(() => {
    splitNotificationCheck = null;
  });
}

subscribeToDataChanges(scheduleSplitNotificationCheck);

/* ── Поток C: семейные категории ── */

async function loadCategoryCatalog(enabled: boolean): Promise<void> {
  const definitions = enabled ? await request<import('../types').FamilyCategory[]>('/categories') : [];
  replaceFamilyCategories(definitions);
}

export function listFamilyCategories(): Promise<import('../types').FamilyCategory[]> {
  return request('/categories');
}

export async function createFamilyCategory(name: string): Promise<import('../types').FamilyCategory> {
  const definition = await request<import('../types').FamilyCategory>('/categories', {
    method: 'POST',
    body: { name },
  });
  addFamilyCategory(definition);
  return definition;
}

export async function renameFamilyCategory(id: string, name: string): Promise<import('../types').FamilyCategory> {
  const definition = await request<import('../types').FamilyCategory>(`/categories/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: { name },
  });
  addFamilyCategory(definition);
  return definition;
}

export async function deleteFamilyCategory(key: import('../types').ExpenseCategory): Promise<void> {
  const id = key.startsWith('custom:') ? key.slice('custom:'.length) : key;
  await request<void>(`/categories/${encodeURIComponent(id)}`, { method: 'DELETE' });
  removeFamilyCategory(key);
  await refreshData().catch(() => {});
}

/** Скрыть предложение из черновика импорта; сервер запоминает выбор для следующих черновиков. */
export function dismissPersonalPurchase(importId: string, lineId: string): Promise<PurchaseImport> {
  return request(`/imports/${encodeURIComponent(importId)}/lines/${encodeURIComponent(lineId)}/dismiss`, {
    method: 'POST',
  });
}

/* === Поток A: подробности целей === */
export interface GoalContribution {
  id: string;
  goalId: string;
  memberId: string | null;
  amount: number;
  date: string;
  createdAt: number;
}

/** История взносов в цель доступна одинаково для серверной и локальной демо-сессии. */
export async function listGoalContributions(goalId: string): Promise<GoalContribution[]> {
  return request<GoalContribution[]>(`/goals/${goalId}/contributions`);
}
