import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { listPendingNotifications } from "../src/lib/admin/bookings.ts";
import { NOTIF_LIST_LIMIT } from "../src/lib/admin/notifications.ts";
import type { Db } from "../src/db/client.ts";

function mockDb(results: Array<{ data?: unknown[] | null; error?: unknown }>) {
  const calls: Array<[string, ...unknown[]]> = [];
  const db = { from(table: string) {
    calls.push(["from", table]);
    const query = {
      select(value: string) { calls.push(["select", value]); return query; },
      eq(...args: unknown[]) { calls.push(["eq", ...args]); return query; },
      order(...args: unknown[]) { calls.push(["order", ...args]); return query; },
      limit(value: number) { calls.push(["limit", value]); return Promise.resolve(results.shift()!); },
    };
    return query;
  } };
  return { db: db as unknown as Db, calls };
}
const row = {
  id: "b1", full_name: "Customer", total: "150.00", created_at: "2026-12-01T00:00:00Z",
  play_date: "2026-12-02", booking_slots: [{ slot_start: "2026-12-01T17:00:00Z" }],
};

test("bell query preserves response, ordering and limit without detail queries", async () => {
  const { db, calls } = mockDb([{ data: [row] }]);
  assert.deepEqual(await listPendingNotifications(db), [{
    id: "b1", fullName: "Customer", total: "150.00", date: "2026-12-02", slotCount: 1, createdAt: row.created_at,
  }]);
  assert.deepEqual(calls.filter(([name]) => name === "from"), [["from", "bookings"]]);
  assert.ok(calls.some((c) => JSON.stringify(c) === JSON.stringify(["eq", "status", "Pending"])));
  assert.ok(calls.some((c) => JSON.stringify(c) === JSON.stringify(["order", "created_at", { ascending: false }])));
  assert.ok(calls.some((c) => c[0] === "limit" && c[1] === NOTIF_LIST_LIMIT));
  assert.match(String(calls.find((c) => c[0] === "select")![1]), /booking_slots!inner\(slot_start\)/);
});

test("legacy database falls back to earliest slot's Manila play date", async () => {
  const { play_date, ...legacy } = row;
  const { db, calls } = mockDb([
    { error: { code: "42703", message: "play_date does not exist" } },
    { data: [legacy] },
  ]);
  assert.equal((await listPendingNotifications(db))[0].date, "2026-12-01");
  assert.equal(calls.filter(([name]) => name === "select").length, 2);
});

test("empty bell feed stays empty; unrelated failures propagate to route", async () => {
  assert.deepEqual(await listPendingNotifications(mockDb([{ data: [] }]).db), []);
  const failure = { code: "08006", message: "connection failed" };
  const { db, calls } = mockDb([{ error: failure }]);
  await assert.rejects(listPendingNotifications(db), (error) => error === failure);
  assert.equal(calls.filter(([name]) => name === "select").length, 1);
});

test("client guards precede polling and speculative fetches", () => {
  const bell = readFileSync(new URL("../src/components/admin/notification-bell.tsx", import.meta.url), "utf8");
  assert.match(bell, /setInterval\(\(\) => \{\s*if \(document.visibilityState === "visible"\) void fetchNotifs/);
  assert.match(bell, /if \(document.visibilityState === "visible"\) void fetchNotifs/);
  const calendar = readFileSync(new URL("../src/components/booking/step1-date-time.tsx", import.meta.url), "utf8");
  assert.match(calendar, /if \(monthCache.has\(adjKey\)\) continue;\s*void fetchMonth\(adj, ids\)/);
});
