import { test } from "node:test";
import assert from "node:assert/strict";
import type { Db } from "../src/db/client";
import { savedPricing } from "../src/lib/booking/saved-pricing";
import { getBookingById } from "../src/lib/admin/bookings";
import { readFileSync } from "node:fs";

const lines = [{ kind: "court", courtId: "c1", detail: "Court @ 2026-11-30T08:00:00Z", unitAmount: "150.00", amount: "150.00", qty: 1 }];
function database(audit: unknown[], outbox: unknown[], fail = false) {
  const calls: string[] = [];
  const db = { from(table: string) {
    calls.push(table);
    const result = { data: table === "audit_log" ? audit : outbox, error: fail ? { message: "offline" } : null };
    const query = { select() { return query; }, eq() { return query; }, in() { return query; }, order() { return query; }, limit() { return query; }, then(resolve: (value: unknown) => unknown) { return Promise.resolve(result).then(resolve); } };
    return query;
  } } as unknown as Db;
  return { db, calls };
}

test("saved pricing prefers durable audit snapshot and validates recorded total", async () => {
  const { db, calls } = database([{ after: { lines } }], []);
  assert.deepEqual(await savedPricing(db, "b1", "150.00"), lines);
  assert.deepEqual(calls, ["audit_log"]);
});

test("legacy outbox snapshot recovers pricing without current rates; missing data stays unknown", async () => {
  assert.deepEqual(await savedPricing(database([], [{ payload: { lines } }]).db, "b1", "150.00"), lines);
  assert.equal(await savedPricing(database([], [{ payload: { lines } }]).db, "b1", "300.00"), null);
  assert.equal(await savedPricing(database([], []).db, "b1", "150.00"), null);
  await assert.rejects(savedPricing(database([], [], true).db, "b1", "150.00"), /original booking pricing/);
});

test("admin booking detail returns original price lines to its API caller", async () => {
  const db = { from(table: string) {
    const data = table === "bookings" ? { id: "b1", total: "150.00", full_name: "Test", email: "test@example.com", phone: "09123456789", status: "Approved", play_date: "2026-11-30" }
      : table === "booking_slots" ? [{ booking_id: "b1", court_id: "c1", slot_start: "2026-11-30T08:00:00Z", courts: { name: "Court 1" } }]
      : table === "audit_log" ? [{ after: { lines } }] : [];
    const query = {
      select() { return query; }, eq() { return query; }, in() { return query; },
      order() { return query; }, limit() { return query; }, single() { return query; },
      then(resolve: (value: unknown) => unknown) { return Promise.resolve({ data, error: null }).then(resolve); },
    };
    return query;
  } } as unknown as Db;
  const booking = await getBookingById(db, "b1");
  assert.deepEqual(booking?.priceLines, lines);
  assert.equal(booking?.slots[0].courtId, "c1");
});

test("creation snapshots and decision/refund payloads preserve server price lines", () => {
  const rpc = readFileSync(new URL("../supabase/rpc-functions.sql", import.meta.url), "utf8");
  for (const action of ["booking.submit", "booking.admin_create"]) {
    const audit = rpc.slice(rpc.indexOf(`'${action}'`));
    assert.match(audit.slice(0, audit.indexOf("-- ── Stamp")), /'lines',\s+p_lines/);
  }
  assert.match(rpc.slice(rpc.indexOf("CREATE OR REPLACE FUNCTION rpc_apply_decision")), /'lines', COALESCE/);
  assert.match(readFileSync(new URL("../supabase/refund.sql", import.meta.url), "utf8"), /'lines', COALESCE/);
});
