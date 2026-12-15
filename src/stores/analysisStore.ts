/**
 * Analysis Store
 *
 * Whether the log analysis (Administration > Analysis) is enabled. Drives the footer
 * Analysis icon and the /analysis page. The settings tab updates it on save.
 */

import { create } from 'zustand';
import { api } from '../api/client';

interface AnalysisStore {
  /** null = not loaded yet */
  enabled: boolean | null;
  fetchEnabled: () => Promise<void>;
  setEnabled: (enabled: boolean) => void;
}

let inFlight: Promise<void> | null = null;

export const useAnalysisStore = create<AnalysisStore>((set) => ({
  enabled: null,

  fetchEnabled: () => {
    inFlight ??= api.get<{ errorSummaryEnabled?: boolean }>('/api/settings/analysis')
      .then((res) => {
        if (res.success && res.result) set({ enabled: res.result.errorSummaryEnabled === true });
      })
      .catch(() => { /* keep previous value */ })
      .finally(() => { inFlight = null; });
    return inFlight;
  },

  setEnabled: (enabled) => set({ enabled }),
}));
