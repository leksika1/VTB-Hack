import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ExpenseCategory, Role, Tab, Toast } from '../types';
import { toMonthKey } from '../utils/date';
import { EXIT_MS } from '../utils/motion';
import { createSafeLocalStorage } from '../utils/safeStorage';

/** Значения из формы расхода при переносе будущей покупки в платёж. */
export interface PaymentPrefill {
  amount?: number;
  category?: ExpenseCategory;
  title?: string;
  dueDate?: string;
}

export type ModalState =
  | { type: 'expenseForm'; expenseId?: string; prefill?: { title?: string; amount?: number; category?: ExpenseCategory } }
  | { type: 'expenseDetails'; expenseId: string }
  | { type: 'budgetForm'; focus?: ExpenseCategory }
  /** planned — a future purchase reserved like a payment, opened from the expense form */
  | { type: 'paymentForm'; paymentId?: string; prefill?: PaymentPrefill; planned?: boolean }
  | { type: 'paymentDetails'; paymentId: string }
  | { type: 'invite' }
  | { type: 'goalForm'; goalId?: string }
  | { type: 'accountContribution'; amount?: number }
  | { type: 'goalContribution'; goalId: string }
  | { type: 'notifications' }
  | null;

export type Theme = 'light' | 'dark' | 'system';
export type DataStatus = 'loading' | 'ready' | 'error';
export type ProfileSection = 'settings' | 'access';

interface UIState {
  tab: Tab;
  profileOpen: boolean;
  profileSection: ProfileSection;
  /** Month the user is viewing. Independent from the date of an expense being edited. */
  monthKey: string;
  /** Direction of the last month change, drives the carousel: 1 — forward, -1 — back */
  monthDirection: 1 | -1;
  modal: ModalState;
  toasts: Toast[];
  theme: Theme;
  dataStatus: DataStatus;
  /** Просмотренные подсказки на Обзоре. */
  viewedStories: string[];
  /** Invite links created in this tab: the server shows a code only once. Key: `${familyId}:${role}` */
  inviteLinks: Record<string, { url: string; expiresAt: number }>;
  setTab: (tab: Tab) => void;
  setProfileOpen: (profileOpen: boolean, section?: ProfileSection) => void;
  setMonthKey: (monthKey: string) => void;
  openModal: (modal: NonNullable<ModalState>) => void;
  closeModal: () => void;
  addToast: (message: string, type?: Toast['type'], action?: Toast['action']) => void;
  removeToast: (id: string) => void;
  setTheme: (theme: Theme) => void;
  setDataStatus: (status: DataStatus) => void;
  markStoryViewed: (storyId: string) => void;
  rememberInviteLink: (familyId: string, role: Role, link: { url: string; expiresAt: number }) => void;
}

export const useUIStore = create<UIState>()(
  persist(
    (set, get) => ({
      tab: 'overview',
      profileOpen: false,
      profileSection: 'settings',
      monthKey: toMonthKey(),
      monthDirection: 1,
      modal: null,
      toasts: [],
      theme: 'light',
      dataStatus: 'loading',
      viewedStories: [],
      inviteLinks: {},

      setTab: (tab) => set({ tab, profileOpen: false }),
      setProfileOpen: (profileOpen, profileSection = 'settings') => set({ profileOpen, profileSection }),
      setMonthKey: (monthKey) =>
        set((state) => (monthKey === state.monthKey ? state : { monthKey, monthDirection: monthKey > state.monthKey ? 1 : -1 })),
      openModal: (modal) => set({ modal }),
      closeModal: () => set({ modal: null }),

      addToast: (message, type = 'success', action) => {
        const id = Math.random().toString(36).slice(2, 8);
        set((state) => ({ toasts: [...state.toasts.slice(-2), { id, message, type, action }] }));
        setTimeout(() => get().removeToast(id), action ? 6000 : 4000);
      },
      removeToast: (id) => {
        if (!get().toasts.some((t) => t.id === id && !t.leaving)) return;
        set((state) => ({ toasts: state.toasts.map((t) => (t.id === id ? { ...t, leaving: true } : t)) }));
        setTimeout(() => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })), EXIT_MS);
      },

      setTheme: (theme) => set({ theme }),
      setDataStatus: (dataStatus) => set({ dataStatus }),
      markStoryViewed: (storyId) => set((state) => state.viewedStories.includes(storyId)
        ? state
        : { viewedStories: [...state.viewedStories, storyId] }),
      rememberInviteLink: (familyId, role, link) =>
        set((state) => ({ inviteLinks: { ...state.inviteLinks, [`${familyId}:${role}`]: link } })),
    }),
    {
      name: 'fb-ui-v2',
      partialize: (s) => ({ theme: s.theme, viewedStories: s.viewedStories }),
      storage: createSafeLocalStorage<Pick<UIState, 'theme' | 'viewedStories'>>(),
      merge: (persisted, current) => {
        const value = typeof persisted === 'object' && persisted !== null && 'theme' in persisted
          ? persisted.theme
          : null;
        const viewedStories = typeof persisted === 'object' && persisted !== null && 'viewedStories' in persisted
          && Array.isArray(persisted.viewedStories)
          ? persisted.viewedStories.filter((item): item is string => typeof item === 'string')
          : [];
        return {
          ...current,
          theme: value === 'dark' || value === 'system' || value === 'light' ? value : 'light',
          viewedStories,
        };
      },
    }
  )
);
