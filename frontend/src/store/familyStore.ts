import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Family, User } from '../types';
import { LOCAL_DEMO_TOKEN } from '../demo/types';
import { createSafeLocalStorage } from '../utils/safeStorage';

export interface SavedSession {
  family: Family;
  currentUserId: string | null;
  unreadNotifications: number;
}

interface FamilyState {
  family: Family | null;
  currentUserId: string | null;
  /** Признак активной браузерной сессии; серверный секрет хранится только в HttpOnly-cookie. */
  hasSession: boolean;
  /** Старый persisted Bearer-токен: используется один раз для перехода на cookie и не сохраняется повторно. */
  legacyToken: string | null;
  /** Unread in-app notifications returned with GET /state. */
  unreadNotifications: number;
  /** Реальная сессия, отложенная на время локального демо. */
  savedSession: SavedSession | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isFamily(value: unknown): value is Family {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.name === 'string'
    && (typeof value.inviteCode === 'string' || value.inviteCode === null)
    && Array.isArray(value.members)
    && value.members.every((member) => isRecord(member)
      && typeof member.id === 'string'
      && typeof member.name === 'string'
      && typeof member.color === 'string');
}

function savedSessionOf(value: unknown): SavedSession | null {
  if (!isRecord(value)) return null;
  if (!isFamily(value.family)
    || (typeof value.currentUserId !== 'string' && value.currentUserId !== null)
    || typeof value.unreadNotifications !== 'number'
    || !Number.isFinite(value.unreadNotifications)) return null;
  return {
    family: value.family,
    currentUserId: value.currentUserId,
    unreadNotifications: Math.max(0, Math.trunc(value.unreadNotifications)),
  };
}

export const useFamilyStore = create<FamilyState>()(
  persist(
    (): FamilyState => ({
      family: null,
      currentUserId: null,
      hasSession: false,
      legacyToken: null,
      unreadNotifications: 0,
      savedSession: null,
    }),
    // v3: data lives on the backend now; v2 held the local mock data
    {
      name: 'fb-family-v3',
      storage: createSafeLocalStorage<FamilyState>(),
      merge: (persisted, current) => {
        if (!isRecord(persisted)) return current;
        const family = isFamily(persisted.family) ? persisted.family : null;
        const oldToken = typeof persisted.token === 'string' ? persisted.token : null;
        const oldSaved = isRecord(persisted.savedSession) ? persisted.savedSession : null;
        const oldSavedToken = oldSaved && typeof oldSaved.token === 'string' ? oldSaved.token : null;
        const demo = family?.isDemo === true || oldToken === LOCAL_DEMO_TOKEN;
        return {
          ...current,
          family,
          currentUserId: typeof persisted.currentUserId === 'string' || persisted.currentUserId === null
            ? persisted.currentUserId
            : null,
          hasSession: demo || persisted.hasSession === true,
          legacyToken: oldToken && oldToken !== LOCAL_DEMO_TOKEN
            ? oldToken
            : oldSavedToken && oldSavedToken !== LOCAL_DEMO_TOKEN ? oldSavedToken : null,
          unreadNotifications: typeof persisted.unreadNotifications === 'number' && Number.isFinite(persisted.unreadNotifications)
            ? Math.max(0, Math.trunc(persisted.unreadNotifications))
            : 0,
          savedSession: savedSessionOf(persisted.savedSession),
        };
      },
      partialize: (state) => ({ ...state, legacyToken: null }),
    }
  )
);

export function useCurrentUser(): User | null {
  return useFamilyStore((s) => s.family?.members.find((m) => m.id === s.currentUserId) ?? null);
}

/** Display name of the record author, tolerant to old data without an author */
export function resolveAuthorName(family: Family | null, authorId: string | null, fallback?: string | null): string {
  const member = authorId ? family?.members.find((m) => m.id === authorId) : undefined;
  return member?.name ?? fallback ?? 'Автор не указан';
}
