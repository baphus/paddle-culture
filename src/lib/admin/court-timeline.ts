import type { getDailyOccupancy } from "./occupancy";
import type { CalendarEvent } from "./calendar";
import type { ClosureRow } from "./config";

const HOUR = 3_600_000;
export const HOUR_PX = 80;
export type TimelineBlock = { id: string; bookingId?: string; name: string; status: string; start: number; end: number };
export type TimelineCourt = { id: string; name: string; inactive?: boolean; blocks: TimelineBlock[] };

export function slotRanges(slots: readonly { courtId: string; start: string }[]) {
  const courts = new Map<string, Set<number>>();
  for (const slot of slots) {
    const time = Date.parse(slot.start);
    if (!Number.isFinite(time)) continue;
    if (!courts.has(slot.courtId)) courts.set(slot.courtId, new Set());
    courts.get(slot.courtId)!.add(time);
  }
  const ranges: { courtId: string; start: number; end: number }[] = [];
  for (const [courtId, times] of courts) {
    for (const start of [...times].sort((a, b) => a - b)) {
      const last = ranges[ranges.length - 1];
      if (last?.courtId === courtId && last.end === start) last.end += HOUR;
      else ranges.push({ courtId, start, end: start + HOUR });
    }
  }
  return ranges;
}

export function occupancyCourts(data: Awaited<ReturnType<typeof getDailyOccupancy>>): TimelineCourt[] {
  return data.courts.map(court => {
    const blocks: TimelineBlock[] = [];
    court.cells.forEach((cell, i) => {
      if (cell.state === "Free") return;
      const start = Date.parse(data.starts[i]!);
      const bookingId = cell.booking?.id;
      const name = cell.booking?.name ?? (cell.state === "Hold" ? "Temporary hold" : "Closed");
      const previous = blocks[blocks.length - 1];
      if (previous && previous.end === start && previous.bookingId === bookingId && previous.status === cell.state && previous.name === name) previous.end += HOUR;
      else blocks.push({ id: `${court.id}:${start}`, bookingId, name, status: cell.state, start, end: start + HOUR });
    });
    return { id: court.id, name: court.name, inactive: court.status !== "active", blocks };
  });
}

export function calendarAnchor(date: string) {
  const [year, month] = date.split("-").map(Number);
  return { anchor: date, year: year!, month: month! };
}

export function dailyScheduleCourts(data: Awaited<ReturnType<typeof getDailyOccupancy>>, events: CalendarEvent[], closures: ClosureRow[], from: number, to: number): TimelineCourt[] {
  const courts = occupancyCourts(data);
  for (const event of events.filter(e => e.status !== "Approved" && e.status !== "Pending")) {
    for (const range of slotRanges(event.courtSlots)) {
      if (range.start >= to || range.end <= from) continue;
      let court = courts.find(c => c.id === range.courtId);
      if (!court) {
        court = { id: range.courtId, name: event.courtSlots.find(s => s.courtId === range.courtId)!.courtName, blocks: [], inactive: true };
        courts.push(court);
      }
      court.blocks.push({ id: `${event.id}:${range.courtId}:${range.start}`, bookingId: event.id, name: event.fullName, status: event.status, start: range.start, end: range.end });
    }
  }
  for (const court of courts) {
    for (const closure of closures) {
      const start = Date.parse(closure.startAt), end = Date.parse(closure.endAt);
      if (start >= to || end <= from || (closure.scope !== "global" && closure.courtId !== court.id)) continue;
      court.blocks.push({ id: `closure:${closure.id}:${court.id}`, name: closure.reason || "Court closure", status: "Closed", start, end });
    }
  }
  return courts;
}

export function blockLanes(blocks: readonly { start: number; end: number }[]) {
  const result = blocks.map(() => ({ lane: 0, lanes: 1 }));
  const sorted = blocks.map((block, index) => ({ ...block, index })).sort((a, b) => a.start - b.start || a.end - b.end);
  let group: number[] = [], ends: number[] = [], groupEnd = -Infinity;
  function finish() { for (const index of group) result[index]!.lanes = ends.length; }
  for (const block of sorted) {
    if (block.start >= groupEnd) { finish(); group = []; ends = []; groupEnd = -Infinity; }
    let lane = ends.findIndex(end => end <= block.start);
    if (lane < 0) lane = ends.length;
    ends[lane] = block.end;
    result[block.index]!.lane = lane;
    group.push(block.index);
    groupEnd = Math.max(groupEnd, block.end);
  }
  finish();
  return result;
}

export function timelinePosition(start: number, end: number, from: number, to: number) {
  const clippedStart = Math.max(start, from), clippedEnd = Math.min(end, to);
  return clippedEnd > clippedStart ? { top: (clippedStart - from) / HOUR * HOUR_PX, height: (clippedEnd - clippedStart) / HOUR * HOUR_PX } : null;
}

export function scheduleDates(date: string) {
  const noon = Date.parse(`${date}T12:00:00Z`);
  return Array.from({ length: 7 }, (_, i) => new Date(noon + (i - 3) * 86_400_000).toLocaleDateString("en-CA", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit" }));
}
export function scheduleDateLabel(date: string) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric" });
}
