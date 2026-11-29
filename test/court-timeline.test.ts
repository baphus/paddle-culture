import { test } from "node:test";
import assert from "node:assert/strict";
import { slotRanges, timelinePosition, scheduleDateLabel, scheduleDates, blockLanes, occupancyCourts, calendarAnchor, dailyScheduleCourts } from "../src/lib/admin/court-timeline";

test("court ranges merge adjacent slots, not gaps or different courts", () => {
  const slots = [
    { courtId: "one", start: "2026-11-29T09:00:00+08:00" },
    { courtId: "two", start: "2026-11-29T10:00:00+08:00" },
    { courtId: "one", start: "2026-11-29T10:00:00+08:00" },
    { courtId: "one", start: "2026-11-29T13:00:00+08:00" },
    { courtId: "one", start: "2026-11-29T09:00:00+08:00" },
  ];
  assert.deepEqual(slotRanges(slots).map(r => [r.courtId, new Date(r.start).toISOString(), new Date(r.end).toISOString()]), [
    ["one", "2026-11-29T01:00:00.000Z", "2026-11-29T03:00:00.000Z"],
    ["one", "2026-11-29T05:00:00.000Z", "2026-11-29T06:00:00.000Z"],
    ["two", "2026-11-29T02:00:00.000Z", "2026-11-29T03:00:00.000Z"],
  ]);
});

test("occupancy merges same booking by ID without merging namesakes or free gaps", () => {
  const booking = { id: "first", name: "Same Name", code: "ABCDE", status: "Approved", starts: [] };
  const data = { starts: ["2026-11-29T01:00:00Z", "2026-11-29T02:00:00Z", "2026-11-29T03:00:00Z", "2026-11-29T04:00:00Z", "2026-11-29T05:00:00Z"], courts: [{ id: "one", name: "Court 1", status: "active", cells: [{ state: "Approved" as const, booking }, { state: "Approved" as const, booking }, { state: "Free" as const }, { state: "Approved" as const, booking }, { state: "Approved" as const, booking: { ...booking, id: "second" } }] }] };
  const blocks = occupancyCourts(data)[0]!.blocks;
  assert.equal(blocks.length, 3);
  assert.equal(blocks[0]!.end - blocks[0]!.start, 7_200_000);
  assert.deepEqual(blocks.map(b => b.bookingId), ["first", "first", "second"]);
});

test("timeline clips overnight ranges to visible day and excludes touching bounds", () => {
  const from = Date.parse("2026-11-29T00:00:00+08:00");
  const to = from + 86_400_000;
  assert.deepEqual(timelinePosition(from - 3_600_000, from + 3_600_000, from, to), { top: 0, height: 80 });
  assert.deepEqual(timelinePosition(to - 3_600_000, to + 3_600_000, from, to), { top: 1840, height: 80 });
  assert.equal(timelinePosition(from - 3_600_000, from, from, to), null);
  assert.equal(timelinePosition(to, to + 3_600_000, from, to), null);
});

test("overlapping historical bookings get separate lanes; adjacent bookings share lane", () => {
  assert.deepEqual(blockLanes([{ start: 0, end: 3 }, { start: 1, end: 2 }, { start: 3, end: 4 }]), [{ lane: 0, lanes: 2 }, { lane: 1, lanes: 2 }, { lane: 0, lanes: 1 }]);
});

test("cross-month selection loads matching month and preserves its rejected booking", () => {
  assert.deepEqual(calendarAnchor("2026-12-01"), { anchor: "2026-12-01", year: 2026, month: 12 });
  assert.deepEqual(calendarAnchor("2027-01-01"), { anchor: "2027-01-01", year: 2027, month: 1 });
  const from = Date.parse("2026-12-01T00:00:00+08:00");
  const event = { id: "rejected", fullName: "Customer", courts: "Court 1", status: "Rejected", date: "2026-12-01", slotLabels: [], slotStarts: [], total: "100", courtSlots: [{ courtId: "one", courtName: "Court 1", start: "2026-12-01T09:00:00+08:00" }] };
  const courts = dailyScheduleCourts({ starts: [], courts: [] }, [event], [], from, from + 86_400_000);
  assert.equal(courts[0]!.blocks[0]!.bookingId, "rejected");
  assert.equal(courts[0]!.blocks[0]!.status, "Rejected");
});

test("selected date label and strip stay on selected date across year boundary", () => {
  assert.equal(scheduleDateLabel("2026-11-29"), "Sun, Nov 29, 2026");
  assert.deepEqual(scheduleDates("2027-01-01"), ["2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04"]);
});
