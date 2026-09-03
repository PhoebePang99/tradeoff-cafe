"use client";

/**
 * Interface-only state for the agent tools: whether the browser registered
 * them, and whether the panel is open.
 *
 * Deliberately *not* part of `useAppStore`. Nothing here is a café number, none
 * of it is persisted, and none of it belongs in the owner's activity ledger —
 * mixing it into the domain store would make every panel re-render when a
 * drawer opens. It is a four-field zustand store because the chip lives in the
 * top bar and the sheet lives at the bottom of the page, so a React context
 * would mean wrapping the whole tree to share one boolean.
 */

import { create } from "zustand";

import type { WebMcpStatus } from "@/lib/webmcp";

export interface WebMcpUiState {
  /** Null until the bridge has run; the chip holds a quiet state until then. */
  status: WebMcpStatus | null;
  panelOpen: boolean;
  setStatus(status: WebMcpStatus): void;
  openPanel(): void;
  closePanel(): void;
  togglePanel(): void;
}

export const useWebMcpUi = create<WebMcpUiState>()((set) => ({
  status: null,
  panelOpen: false,
  setStatus: (status) => set({ status }),
  openPanel: () => set({ panelOpen: true }),
  closePanel: () => set({ panelOpen: false }),
  togglePanel: () => set((state) => ({ panelOpen: !state.panelOpen })),
}));
