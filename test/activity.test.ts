import { test } from "node:test";
import assert from "node:assert/strict";
import { projectActivity } from "../src/lib/admin/activity";
import { searchActivity } from "../src/lib/admin/activity-search";
import type { Db } from "../src/db/client";
import { listBookings } from "../src/lib/admin/bookings";

const id = "0308ad19-3c67-4e34-9d38-b5efcff6b3ca";
const row = { id, actor: "owner@example.com", action: "booking.admin_create", entity: "booking", entity_id: id, at: "2026-11-29T06:00:00Z", before: null, after: { total: 250, trackingToken: "private-token", courtId: id, reason: `Related ${id}` } };
test("activity uses readable context and allowlisted facts, never raw audit data", () => {
  const item = projectActivity(row, { id, full_name: "Sam", total: "250", status: "Approved", booking_slots: [{ slot_start: "2026-11-29T06:00:00Z", courts: { name: "Court 1" } }] });
  assert.equal(item.action, "created an internal booking");
  assert.match(item.context, /Booking for Sam · Court 1/);
  assert.match(item.context, /2:00 PM–3:00 PM/);
  assert.equal(item.bookingId, id);
  const visible = JSON.stringify({ actor: item.actor, context: item.context, action: item.action, facts: item.facts });
  assert.ok(!visible.includes(id));
  assert.ok(!visible.includes("private-token"));
  assert.match(visible, /250/);
});
test("deleted booking uses snapshot name without broken booking link", () => {
  const item = projectActivity({ ...row, action: "booking.delete", actor: id, before: { fullName: "Pat", total: 500 }, after: null });
  assert.equal(item.context, "Booking for Pat");
  assert.equal(item.bookingId, undefined);
  assert.ok(!item.actor.includes(id));
});
test("unknown events and missing context have honest readable fallbacks", () => {
  const item = projectActivity({ ...row, action: "future.event", before: null, after: { secret: id } });
  assert.equal(item.action, "recorded activity");
  assert.equal(item.context, "Booking unavailable");
  assert.deepEqual(item.facts, []);
});

test("pricing, expense and admin facts retain readable audit meaning", () => {
  const pricing = projectActivity({ ...row, action: "pricing.update", entity: "pricing_rule", before: { amount: "150" }, after: { amount: "200" } });
  assert.match(pricing.facts.find(f => f.label === "Amount")!.value, /150.*200/);
  const expense = projectActivity({ ...row, action: "expense.update", entity: "expense", before: { title: "Water", amount_centavos: 10000 }, after: { title: "Water refill", amount_centavos: 12500 } });
  assert.equal(expense.action, "updated an expense");
  assert.match(expense.facts.find(f => f.label === "Expense")!.value, /Water.*Water refill/);
  assert.match(expense.facts.find(f => f.label === "Amount")!.value, /100.*125/);
  assert.equal(projectActivity({ ...row, action: "admin_user.deactivate" }).action, "deactivated an admin");
});

function searchDb(bookings: { id: string }[], audits: typeof row[], fail = false) {
  return { from(table: string) {
    const query = {
      select() { return this; }, ilike() { return this; }, order() { return this; },
      eq(_key: string, value: string) { selected = selected.filter(item => "action" in item && item.action === value); return this; },
      async range(from: number, to: number) { return { data: selected.slice(from, to + 1), error: fail ? { message: "read failed" } : null }; },
    };
    let selected: ({ id: string } | typeof row)[] = table === "bookings" ? bookings : audits;
    return query;
  } } as unknown as Db;
}

test("customer search walks beyond 500 matching bookings and clamps last page", async () => {
  const bookings = Array.from({ length: 501 }, (_, i) => ({ id: String(i) }));
  const audits = bookings.map(b => ({ ...row, id: b.id, entity_id: b.id }));
  const result = await searchActivity(searchDb(bookings, audits), "Sam", "", 26, 20);
  assert.equal(result.total, 501);
  assert.equal(result.rows[0].id, "500");
  const clamped = await searchActivity(searchDb(bookings, audits), "Sam", "", 100, 20);
  assert.equal(clamped.page, 26);
  assert.equal(clamped.rows[0].id, "500");
});

test("search matches displayed action wording and saved deleted customer names", async () => {
  const approved = { ...row, action: "booking.approve" };
  assert.equal((await searchActivity(searchDb([], [approved]), "approved payment", "", 1, 20)).total, 1);
  assert.equal((await searchActivity(searchDb([], [row]), "internal booking", "", 1, 20)).total, 1);
  const deleted = { ...row, after: { ...row.after, fullName: "Sam" } };
  assert.equal((await searchActivity(searchDb([], [deleted]), "Sam", "", 1, 20)).total, 1);
  await assert.rejects(searchActivity(searchDb([], [], true), "Sam", "", 1, 20), /read failed/);
});

test("focused booking applies exact ID to count and page even when booking is old", async () => {
  const calls: { table: string; columns: string; filters: [string, string][] }[] = [];
  const db = { from(table: string) {
    const call = { table, columns: "", filters: [] as [string, string][] }; calls.push(call);
    const query = {
      select(columns: string) { call.columns = columns; return this; },
      eq(key: string, value: string) { call.filters.push([key, value]); return this; },
      in() { return this; }, order() { return this; },
      async range() {
        const focused = call.filters.some(([key, value]) => key === "id" && value === id);
        return { data: call.columns === "id" || !focused ? [] : [{ id, full_name: "Old booking", total: "250", status: "Approved", created_at: row.at, email: "", phone: "", tracking_token: "", tracking_code: "", reject_reason: null }], count: focused ? 1 : 100, error: null };
      },
      then(resolve: (value: unknown) => unknown) { return Promise.resolve({ data: [], error: null }).then(resolve); },
    };
    return query;
  } } as unknown as Db;
  const result = await listBookings(db, { q: "", status: "all", from: "", to: "", page: 1, focusId: id });
  assert.equal(result.total, 1);
  assert.equal(result.rows[0].id, id);
  for (const call of calls.filter(c => c.table === "bookings")) assert.deepEqual(call.filters, [["id", id]]);
});

test("admin search applies exact uppercase tracking code to both count and results", async () => {
  const filters: string[] = [];
  const db = { from(table: string) {
    assert.equal(table, "bookings");
    return {
      select() { return this; }, order() { return this; },
      or(filter: string) { filters.push(filter); return this; },
      async range() { return { data: [], count: 1, error: null }; },
    };
  } } as unknown as Db;
  await listBookings(db, { q: "ab3k7", status: "all", from: "", to: "", page: 1 });
  assert.deepEqual(filters, Array(2).fill("tracking_code.eq.AB3K7,full_name.ilike.%ab3k7%"));
});
