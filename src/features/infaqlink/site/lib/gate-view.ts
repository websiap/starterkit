/** Counts one gate view (aggregate per link per day). Fire-and-forget; never blocks the reader. */
export function recordGateView(linkId?: string) {
  try {
    const body = JSON.stringify(linkId ? { linkId } : {});
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      if (navigator.sendBeacon("/api/gate-view", new Blob([body], { type: "application/json" }))) return;
    }
    void fetch("/api/gate-view", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Counting views must never break the gate.
  }
}
