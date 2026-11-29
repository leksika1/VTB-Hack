import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Family, User } from '../types';
import { createSafeLocalStorage } from '../utils/safeStorage';

export interface SavedSession {
  family: Family;
  currentUserId: string | null;
  token: string;
  unreadNotifications: number;
}

interface FamilyState {
  family: Family | null;
  currentUserId: string | null;
  /** Токен сервера или маркер local-demo, который никогда не отправляется в сеть. */
  token: string | null;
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

function isSavedSession(value: unknown): value is SavedSession {
  return isRecord(value)
    && isFamily(value.family)
    && (typeof value.currentUserId === 'string' || value.currentUserId === null)
    && typeof value.token === 'string'
    && typeof value.unreadNotifications === 'number'
    && Number.isFinite(value.unreadNotifications);
}

export const useFamilyStore = create<FamilyState>()(
  persist(
    (): FamilyState => ({
      family: null,
      currentUserId: null,
      token: null,
      unreadNotifications: 0,
      savedSession: null,
    }),
    // v3: data lives on the backend now; v2 held the local mock data
    {
      name: 'fb-family-v3',
      storage: createSafeLocalStorage<FamilyState>(),
      merge: (persisted, current) => {
        if (!isRecord(persisted)) return current;
        return {
          ...current,
          family: isFamily(persisted.family) ? persisted.family : null,
          currentUserId: typeof persisted.currentUserId === 'string' || persisted.currentUserId === null
            ? persisted.currentUserId
            : null,
          token: typeof persisted.token === 'string' || persisted.token === null ? persisted.token : null,
          unreadNotifications: typeof persisted.unreadNotifications === 'number' && Number.isFinite(persisted.unreadNotifications)
            ? Math.max(0, Math.trunc(persisted.unreadNotifications))
            : 0,
          savedSession: isSavedSession(persisted.savedSession) ? persisted.savedSession : null,
        };
      },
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
