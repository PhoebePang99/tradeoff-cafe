"use client";

/**
 * Mounts the tool registry once, after hydration.
 *
 * It renders nothing. Its whole job is to hand the live store to
 * `registerWebMcpTools` — so a tool call and a click go through the same
 * actions — and to publish the resulting status to the chip and the panel.
 *
 * After hydration on purpose: the tools read and write the store, and a tool
 * that answered before localStorage had been read would describe a café the
 * owner does not have.
 */

import { useEffect } from "react";

import { registerWebMcpTools } from "@/lib/webmcp";
import { useAppStore, useHydrated } from "@/store/appStore";
import { useWebMcpUi } from "./status";

/** `?tools=open` opens the panel on load — the link to send a judge. */
function deepLinkWantsPanel(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return new URLSearchParams(window.location.search).get("tools") === "open";
  } catch {
    return false;
  }
}

export function WebMcpBridge() {
  const hydrated = useHydrated();
  const setStatus = useWebMcpUi((state) => state.setStatus);
  const openPanel = useWebMcpUi((state) => state.openPanel);

  useEffect(() => {
    if (!hydrated) return;

    // `useAppStore` is the zustand store object itself: `getState()` returns the
    // current state *and* the actions, which is exactly the `ToolStore` shape
    // the tools ask for. No adapter, no second copy of anything.
    const handle = registerWebMcpTools(useAppStore, { onStatus: setStatus });
    setStatus({
      status: handle.status,
      supported: handle.status === "registered",
      tools: handle.tools,
      registeredNames: [],
      updatedAt: Date.now(),
    });
    void handle.ready.then(setStatus).catch(() => undefined);

    if (deepLinkWantsPanel()) openPanel();

    return () => handle.dispose();
  }, [hydrated, setStatus, openPanel]);

  return null;
}
