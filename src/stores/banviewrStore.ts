/**
 * BanviewR Store
 *
 * Whether the read-only BanviewR integration is usable, and the BanviewR UI URL for links.
 * The API token never reaches the browser: every read goes through /api/banviewr on the server.
 */

import { create } from 'zustand';
import { api } from '../api/client';
import { usePluginStore } from './pluginStore';

export interface BanviewrStatus {
  configured: boolean;
  url: string;
  reachable: boolean;
  version: string | null;
  readOnly: boolean | null;
  error: string | null;
}

interface BanviewrStore {
  status: BanviewrStatus | null;
  loading: boolean;
  fetchStatus: (force?: boolean) => Promise<void>;
}

const STALE_MS = 60_000;
let lastFetch = 0;

export const useBanviewrStore = create<BanviewrStore>((set, get) => ({
  status: null,
  loading: false,

  fetchStatus: async (force = false) => {
    if (get().loading) return;
    if (!force && get().status && Date.now() - lastFetch < STALE_MS) return;
    set({ loading: true });
    try {
      const res = await api.get<BanviewrStatus & { ok: boolean }>('/api/banviewr/status');
      if (res.success && res.result) {
        const { ok: _ok, ...status } = res.result;
        set({ status });
      }
      lastFetch = Date.now();
    } finally {
      set({ loading: false });
    }
  },
}));

/** Link to a page of the BanviewR UI (paths from its router: /, /stats, /firewall, /config, /hosts/{id}/ips/{ip}...) */
export function banviewrLink(base: string, path = '/'): string {
  let end = base.length;
  while (end > 0 && base[end - 1] === '/') end--;
  const page = path.startsWith('/') ? path : '/' + path;
  return base.slice(0, end) + page;
}

/** Migration and setup guide in the LogviewR repository, in the UI language */
export function banviewrGuideUrl(lang: string): string {
  const file = lang.startsWith('en') ? 'BANVIEWR.md' : 'BANVIEWR.fr.md';
  return `https://github.com/Erreur32/LogviewR/blob/main/Docs/${file}`;
}

export interface EnableResult {
  ok: boolean;
  code?: string;
  error?: string;
}

/** Server switch: tests BanviewR, then enables its plugin. Refreshes the plugin and BanviewR stores. */
export async function enableBanviewr(): Promise<EnableResult> {
  const res = await api.post<EnableResult>('/api/banviewr/migrate');
  const result: EnableResult = res.success && res.result ? res.result : { ok: false, error: res.error?.message };
  if (result.ok) {
    await Promise.all([usePluginStore.getState().fetchPlugins(true), useBanviewrStore.getState().fetchStatus(true)]);
  }
  return result;
}

/** i18n key (banviewr.settings.hint.*) saying what to do for a BanviewR / client error code */
const HINTS = new Set(['UNREACHABLE', 'TIMEOUT', 'INVALID_RESPONSE', 'UNAUTHORIZED', 'FORBIDDEN', 'NO_TOKEN', 'VALIDATION', 'RATE_LIMITED', 'BAD_TOKEN']);
export function banviewrHintKey(code: string | undefined): string {
  if (code && HINTS.has(code)) return code;
  if (code?.startsWith('HTTP_')) return 'INVALID_RESPONSE';
  return 'OTHER';
}
