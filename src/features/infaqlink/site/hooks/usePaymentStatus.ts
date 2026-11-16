import { useCallback, useEffect, useRef, useState } from "react";
import {
  isFinalStatus,
  parseStatusMessage,
  PING_MS,
  POLL_MS,
  reconnectDelay,
  shouldFallBackToPolling,
  shouldListen,
  statusSocketUrl,
} from "@/features/infaqlink/site/lib/payment-status-sync";
import type { PaymentStatusResponse } from "@/features/infaqlink/site/types/payment";

/**
 * Live payment status for /status/:orderId.
 *
 * Phones drop WebSockets while the reader is in their e-wallet app, which is exactly when
 * the payment lands. So whenever the page becomes visible again (visibilitychange, pageshow
 * from bfcache, online) the status is fetched once over HTTP, then the socket reconnects.
 * Three connections in a row that never open switch to polling every 5 s.
 */
export function usePaymentStatus(orderId: string | undefined) {
  const [data, setData] = useState<PaymentStatusResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);

  const dataRef = useRef<PaymentStatusResponse | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const failuresRef = useRef(0);
  const attemptRef = useRef(0);
  const retryTimer = useRef<number | undefined>(undefined);
  const pingTimer = useRef<number | undefined>(undefined);
  const pollTimer = useRef<number | undefined>(undefined);
  const finalRef = useRef(false);
  const disposedRef = useRef(false);

  const stopAll = useCallback(() => {
    window.clearTimeout(retryTimer.current);
    window.clearInterval(pingTimer.current);
    window.clearInterval(pollTimer.current);
    retryTimer.current = pingTimer.current = pollTimer.current = undefined;
    const ws = wsRef.current;
    wsRef.current = null;
    if (ws && ws.readyState <= WebSocket.OPEN) ws.close(1000);
  }, []);

  const apply = useCallback(
    (next: PaymentStatusResponse) => {
      if (disposedRef.current || (dataRef.current?.status === "paid" && next.status !== "paid")) return;
      dataRef.current = next;
      setData(next);
      setIsError(false);
      if (isFinalStatus(next.status)) {
        finalRef.current = true;
        stopAll();
      }
    },
    [stopAll]
  );

  const fetchOnce = useCallback(async () => {
    if (!orderId) return;
    try {
      const response = await fetch(`/api/payment-status/${encodeURIComponent(orderId)}`);
      if (!response.ok) throw new Error("Failed to fetch payment status");
      apply((await response.json()) as PaymentStatusResponse);
    } catch {
      if (!dataRef.current) setIsError(true);
    } finally {
      setIsLoading(false);
    }
  }, [orderId, apply]);

  const startPolling = useCallback(() => {
    if (pollTimer.current || finalRef.current || disposedRef.current) return;
    pollTimer.current = window.setInterval(() => void fetchOnce(), POLL_MS);
  }, [fetchOnce]);

  const connect = useCallback(() => {
    if (!orderId || finalRef.current || disposedRef.current) return;
    if (dataRef.current && !shouldListen(dataRef.current.status)) return;
    if (wsRef.current) return;
    if (shouldFallBackToPolling(failuresRef.current)) {
      startPolling();
      return;
    }
    if (document.visibilityState !== "visible") return;
    window.clearTimeout(retryTimer.current);
    retryTimer.current = undefined;

    let opened = false;
    let ws: WebSocket;
    try {
      ws = new WebSocket(statusSocketUrl(window.location, orderId));
    } catch {
      failuresRef.current += 1;
      startPolling();
      return;
    }
    wsRef.current = ws;

    ws.onopen = () => {
      opened = true;
      failuresRef.current = 0;
      attemptRef.current = 0;
      pingTimer.current = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send("ping");
      }, PING_MS);
    };
    ws.onmessage = (event) => {
      const next = parseStatusMessage<PaymentStatusResponse>(event.data);
      if (next) apply(next);
    };
    ws.onclose = () => {
      window.clearInterval(pingTimer.current);
      pingTimer.current = undefined;
      if (wsRef.current === ws) wsRef.current = null;
      if (finalRef.current || disposedRef.current) return;
      if (!opened) failuresRef.current += 1;
      if (shouldFallBackToPolling(failuresRef.current)) {
        startPolling();
        return;
      }
      if (document.visibilityState !== "visible") return; // resume handler reconnects
      const delay = reconnectDelay(attemptRef.current);
      attemptRef.current += 1;
      retryTimer.current = window.setTimeout(() => {
        retryTimer.current = undefined;
        connect();
      }, delay);
    };
  }, [orderId, apply, startPolling]);

  // Initial load, then listen while pending.
  useEffect(() => {
    if (!orderId) return;
    disposedRef.current = false;
    finalRef.current = false;
    failuresRef.current = 0;
    attemptRef.current = 0;
    dataRef.current = null;
    setData(null);
    setIsLoading(true);
    setIsError(false);
    void fetchOnce().then(connect);
    return () => {
      disposedRef.current = true;
      stopAll();
    };
  }, [orderId, fetchOnce, connect, stopAll]);

  // Back from the e-wallet app: check now, then reconnect if the socket died.
  useEffect(() => {
    if (!orderId) return;
    const resume = () => {
      if (document.visibilityState !== "visible" || finalRef.current) return;
      void fetchOnce().then(connect);
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) resume();
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("online", resume);
    return () => {
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("online", resume);
    };
  }, [orderId, fetchOnce, connect]);

  return { data, isLoading, isError, refetch: fetchOnce };
}
