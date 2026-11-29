import { test } from "node:test";
import assert from "node:assert/strict";
import { groupCourtSlots } from "../src/lib/courts";
import { priceItems, validPriceLines } from "../src/lib/booking/price-items";
import type { TotalLine } from "../src/lib/booking/pricing";

const slots = [16, 17, 18, 20].map(hour => ({ courtId: "c1", courtName: "Court 1", slotStart: `2026-11-30T${hour - 8}:00:00Z`.replace("T8:", "T08:").replace("T9:", "T09:") }));
const lines: TotalLine[] = slots.map((s, i) => ({ kind: "court", courtId: s.courtId, detail: `Court @ ${s.slotStart}`, unitAmount: i ? "300.00" : "150.00", qty: 1, amount: i ? "300.00" : "150.00" }));

test("rate changes and gaps split items; consecutive equal rates merge", () => {
  const items = priceItems(lines, slots);
  assert.deepEqual(items.map(i => i.amount), ["150.00", "600.00", "300.00"]);
  assert.match(items[1].detail, /2 hours × ₱300.00\/hour/);
  assert.equal(validPriceLines(lines, "1050.00"), lines);
  assert.equal(validPriceLines(lines, "900.00"), null);
  assert.equal(validPriceLines([{ ...lines[0], amount: "bad" }], "150.00"), null);
});

test("tracking groups same-name courts by ID without dropping charged items", () => {
  const duplicateNames = [slots[0], { ...slots[1], courtId: "c2", courtName: slots[0].courtName }];
  const groups = groupCourtSlots(duplicateNames);
  assert.equal(groups.length, 2);
  const charged = duplicateNames.map(s => ({ ...lines[0], courtId: s.courtId, detail: `Court @ ${s.slotStart}` }));
  const items = priceItems(charged, groups.flatMap(g => g.slotStarts.map(slotStart => ({ courtId: g.courtId!, courtName: g.courtName, slotStart }))));
  assert.deepEqual(items.map(item => item.amount), ["150.00", "150.00"]);
});

test("different courts and Manila dates never merge", () => {
  const next = { ...slots[0], courtId: "c2" };
  assert.equal(priceItems([lines[0], { ...lines[0], courtId: "c2" }], [slots[0], next]).length, 2);
  const midnightSlots = ["2026-11-30T15:00:00Z", "2026-11-30T16:00:00Z"].map(slotStart => ({ ...slots[0], slotStart }));
  const midnightLines = midnightSlots.map(s => ({ ...lines[0], detail: `Court @ ${s.slotStart}` }));
  assert.equal(priceItems(midnightLines, midnightSlots).length, 2);
});
