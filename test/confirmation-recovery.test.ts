import assert from "node:assert/strict";
import { test } from "node:test";
import { clearConfirmation, loadConfirmation, saveConfirmation } from "../src/lib/booking/confirmation-recovery";
import { submitBodySchema } from "../src/lib/booking/validation";

const confirmation = {
  trackingToken: "a".repeat(64), trackingCode: "AB3K7", total: "800.00",
  courtNames: ["Court 2"], slotStarts: ["2026-11-29T12:00:00.000Z"],
  slotGroups: [{ courtId: "court-2", courtName: "Court 2", slotStarts: ["2026-11-29T12:00:00.000Z"] }],
  dateStr: "2026-11-29", emailDeferred: true,
  details: { fullName: "Test Player", email: "player@example.com", phone: "09171234567", paddleQty: 0, paddleHours: null, ball: false },
};

let localStorageAccesses = 0;

function openTab(session = new Map<string, string>()) {
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    sessionStorage: {
      getItem: (key: string) => session.get(key) ?? null,
      setItem: (key: string, value: string) => session.set(key, value),
      removeItem: (key: string) => session.delete(key),
    },
    localStorage: {
      getItem: () => { localStorageAccesses++; return null; },
      setItem: () => { localStorageAccesses++; },
      removeItem: () => { localStorageAccesses++; },
    },
  } });
  return session;
}

test("confirmation survives reloading its own tab without persisting payment state", () => {
  const session = openTab();
  const input = { ...confirmation, proof: "not stored", idempotencyKey: "not stored" };
  saveConfirmation(input);
  openTab();
  assert.equal(loadConfirmation(), null);
  openTab(session);
  assert.deepEqual(loadConfirmation(), confirmation);
  clearConfirmation();
  assert.equal(loadConfirmation(), null);
  assert.equal(localStorageAccesses, 0);
});

test("invalid saved confirmation is discarded", () => {
  const session = openTab();
  saveConfirmation(confirmation);
  session.set([...session.keys()][0], JSON.stringify({ ...confirmation, trackingToken: "/unexpected" }));
  assert.equal(loadConfirmation(), null);
  assert.equal(session.size, 0);
});

test("booking submit requires a valid email address", () => {
  const request = {
    holdTokens: ["hold-token-example"], idempotencyKey: "booking-example",
    proof: { path: "receipt.png", mime: "image/png", bytes: 1024 },
  };
  for (const email of [undefined, "", "invalid"]) {
    assert.equal(submitBodySchema.safeParse({ ...request, customer: { ...confirmation.details, email } }).success, false);
  }
  assert.equal(submitBodySchema.safeParse({ ...request, customer: confirmation.details }).success, true);
});
