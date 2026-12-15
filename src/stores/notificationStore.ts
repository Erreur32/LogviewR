/**
 * App-wide notification store: short action feedback toasts (ok / error).
 * Header reads from this store to display a centered notification zone.
 */

import { create } from 'zustand';

export type NotifType = 'action';

export interface AppNotification {
  id: number;
  type: NotifType;
  message?: string;
  ok?: boolean;
  createdAt: number;
}

const TTL_ACTION = 5_000; // 5s, action feedback

// Hard cap on concurrently visible notifications (FIFO: oldest drop when exceeded).
// Keeps the header stack readable and prevents visual overlap.
const MAX_VISIBLE = 4;

let _nextId = 1;

function pushCapped(list: AppNotification[], next: AppNotification): AppNotification[] {
  const merged = [...list, next];
  return merged.length > MAX_VISIBLE ? merged.slice(merged.length - MAX_VISIBLE) : merged;
}

interface NotificationState {
  notifications: AppNotification[];
  addAction: (message: string, ok: boolean) => number;
  dismiss: (id: number) => void;
  dismissAll: () => void;
}

export const useNotificationStore = create<NotificationState>((set, get) => ({
  notifications: [],

  addAction: (message, ok) => {
    const id = _nextId++;
    set(s => ({ notifications: pushCapped(s.notifications, { id, type: 'action', message, ok, createdAt: Date.now() }) }));
    setTimeout(() => get().dismiss(id), TTL_ACTION);
    return id;
  },

  dismiss: (id) => {
    set(s => ({ notifications: s.notifications.filter(n => n.id !== id) }));
  },

  dismissAll: () => {
    set({ notifications: [] });
  },
}));
