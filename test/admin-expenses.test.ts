import { test } from "node:test";
import assert from "node:assert/strict";
import { listExpenses, expenseInputSchema, EXPENSE_CATEGORIES } from "../src/lib/admin/expenses.ts";
import { manilaDateStr } from "../src/lib/booking/slots.ts";
import type { Db } from "../src/db/client.ts";

test("expenses paginate filtered results and clamp invalid or deleted last pages", async () => {
  for (const [requested, total, expectedPage, expectedRange] of [
    [2, 45, 2, [20, 39]],
    [99, 21, 2, [20, 39]],
    [3, 20, 1, [0, 19]],
    [NaN, 45, 1, [0, 19]],
    [Infinity, 45, 1, [0, 19]],
    [-1, 45, 1, [0, 19]],
    [2, 0, 1, null],
  ] as const) {
    const ranges: number[][] = [];
    const filters: unknown[][] = [];
    const orders: string[] = [];
    const db = { from(table: string) {
      assert.equal(table, "expenses");
      const query = {
        select() { return query; },
        gte(...args: unknown[]) { filters.push(args); return query; },
        lte(...args: unknown[]) { filters.push(args); return query; },
        eq(...args: unknown[]) { filters.push(args); return query; },
        ilike(...args: unknown[]) { filters.push(args); return query; },
        order(column: string) { orders.push(column); return query; },
        range(start: number, end: number) { ranges.push([start, end]); return query; },
        then(resolve: (value: unknown) => unknown) { return Promise.resolve({ data: [], count: total, error: null }).then(resolve); },
      };
      return query;
    } } as unknown as Db;
    const result = await listExpenses(db, { from: "2026-10-01", to: "2026-10-31", category: "Utilities", q: "lights", page: requested });
    assert.equal(result.page, expectedPage);
    assert.equal(result.total, total);
    assert.equal(result.totalPages, Math.ceil(total / 20));
    assert.deepEqual(ranges, expectedRange ? [expectedRange] : []);
    const expectedFilters = [["paid_date", "2026-10-01"], ["paid_date", "2026-10-31"], ["category", "Utilities"], ["title", "%lights%"]];
    assert.deepEqual(filters, total ? [...expectedFilters, ...expectedFilters] : expectedFilters);
    assert.deepEqual(orders, total ? ["paid_date", "id"] : []);
  }
});

const valid = {
  title: "Court lights",
  category: "Utilities",
  amountCentavos: 125050,
  paidDate: "2026-10-20",
};

test("expense input accepts a titled, positive centavo expense in a supported category", () => {
  const result = expenseInputSchema.safeParse(valid);
  assert.equal(result.success, true);
  if (result.success) assert.equal(result.data.title, "Court lights");
});

test("expense input rejects blank titles, unsupported categories, and non-positive amounts", () => {
  assert.equal(expenseInputSchema.safeParse({ ...valid, title: "  " }).success, false);
  assert.equal(expenseInputSchema.safeParse({ ...valid, category: "Travel" }).success, false);
  assert.equal(expenseInputSchema.safeParse({ ...valid, amountCentavos: 0 }).success, false);
  assert.equal(expenseInputSchema.safeParse({ ...valid, amountCentavos: 12.5 }).success, false);
  assert.ok(EXPENSE_CATEGORIES.includes("Other"));
});

test("expense input validates calendar dates and rejects future Manila paid dates", () => {
  assert.equal(expenseInputSchema.safeParse({ ...valid, paidDate: "2026-02-30" }).success, false);
  assert.equal(expenseInputSchema.safeParse({ ...valid, paidDate: "not-a-date" }).success, false);
  const tomorrow = new Date(`${manilaDateStr(new Date())}T00:00:00+08:00`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const nextDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(tomorrow);
  assert.equal(expenseInputSchema.safeParse({ ...valid, paidDate: nextDate }).success, false);
});
