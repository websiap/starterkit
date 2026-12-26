import assert from "node:assert/strict";
import { contentUrl, gateReturnUrl } from "./public-navigation";
import { isFinalStatus, parseStatusMessage, reconnectDelay, shouldFallBackToPolling, shouldListen, statusSocketUrl } from "./payment-status-sync";

// Run with: bun src/features/infaqlink/site/lib/public-client.check.ts
const target = "https://example.org/materi?next=a%26b&discount=50%25#bab-2";
assert.equal(contentUrl(target), target);
assert.equal(contentUrl("javascript:alert(1)"), "");
assert.equal(contentUrl("data:text/html,<script>alert(1)</script>", target), target);
assert.equal(contentUrl("not a URL"), "");
const retry = new URL(gateReturnUrl(target, null, "25000"), "https://infaq.test");
assert.equal(retry.searchParams.get("link"), target);
assert.equal(retry.searchParams.get("method"), "1");
assert.equal(retry.searchParams.get("amount"), "25000");
assert.equal(gateReturnUrl(target, "materi/1", "5000"), "/l/materi%2F1?amount=5000&method=1");
assert.equal(gateReturnUrl("", null, "5000"), "/?amount=5000&method=1");
assert.equal(gateReturnUrl(target, "abc"), "/l/abc");
for (const status of ["paid", "expired", "failed", "cancelled"]) assert.ok(isFinalStatus(status));
assert.ok(shouldListen("pending"));
assert.ok(!shouldListen("paid"));
assert.deepEqual([0, 1, 2, 3, 4, 20].map(reconnectDelay), [1000, 2000, 4000, 8000, 15000, 15000]);
assert.ok(!shouldFallBackToPolling(2));
assert.ok(shouldFallBackToPolling(3));
assert.equal(statusSocketUrl({ protocol: "https:", host: "infaq.test" }, "order/1"), "wss://infaq.test/api/payment-status/order%2F1/ws");
assert.equal(statusSocketUrl({ protocol: "http:", host: "localhost:5173" }, "order"), "ws://localhost:5173/api/payment-status/order/ws");
assert.deepEqual(parseStatusMessage('{"type":"status","status":"paid","amount":"5000"}'), { status: "paid", amount: "5000" });
for (const invalid of ["pong", "{oops", "null", '{"type":"other"}', new ArrayBuffer(2)]) assert.equal(parseStatusMessage(invalid), null);
