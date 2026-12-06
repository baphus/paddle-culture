import { TZDate } from "@date-fns/tz";
import { addMonths } from "date-fns";
import type { Db } from "@/db/client";
import { MANILA_TZ } from "@/lib/booking/constants";
import { manilaDateStr, manilaWallClock } from "@/lib/booking/slots";
import { formatSlotRanges, slotRangeLabel } from "@/lib/admin/bookings";

// All Drizzle ORM imports replaced with @supabase/supabase-js HTTP client.

/**
 * UTC ISO string for a range bound. Range bounds here can be TZDate, whose
 * overridden `toISOString` prints `...+08:00` — Postgres would read that as
 * 16:00Z the day before, widening the query window by 8h.
 */
function utcIso(d: Date): string {
  return new Date(d.getTime()).toISOString();
}

export interface CalendarEvent {
  id: string;
  fullName: string;
  courts: string;
  status: string;
  date: string;
  slotLabels: string[];
  slotStarts: string[];
  courtSlots: { courtId: string; courtName: string; start: string }[];
  total: string;
}

export function formatConsecutiveSlots(slotStarts: string[]): string {
  return formatSlotRanges(slotStarts).join(", ") || "—";
}

async function buildEvents(
  db: Db,
  rangeStart: Date,
  rangeEnd: Date,
): Promise<CalendarEvent[]> {
  type SlotRow = { booking_id: string; court_id: string; slot_start: string; courts: unknown };
  function getCourtName(s: SlotRow): string {
    const c = s.courts;
    if (!c) return s.court_id;
    if (Array.isArray(c)) return (c[0] as { name?: string })?.name ?? s.court_id;
    return (c as { name?: string })?.name ?? s.court_id;
  }

  const { data: slotData, error: slotError } = await db
    .from("booking_slots")
    .select("booking_id,court_id,slot_start,courts(name)")
    .gte("slot_start", utcIso(rangeStart))
    .lt("slot_start", utcIso(rangeEnd))
    .limit(2000);

  if (slotError) throw new Error(slotError.message);
  if (!slotData || slotData.length === 0) return [];

  const bookingIds = [...new Set((slotData as SlotRow[]).map((s) => s.booking_id))];

  type BookingRow = { id: string; full_name: string; status: string; total: string };
  // .in() ids are chunked so the URL stays under the PostgREST/proxy length limit.
  const bookingRows: BookingRow[] = [];
  for (let i = 0; i < bookingIds.length; i += 100) {
    const { data, error: bookingError } = await db
      .from("bookings")
      .select("id,full_name,status,total")
      .in("id", bookingIds.slice(i, i + 100))
      .in("status", ["Approved", "Pending"]);

    if (bookingError) throw new Error(bookingError.message);
    if (data) bookingRows.push(...(data as BookingRow[]));
  }

  const bookingMap = new Map(bookingRows.map((b) => [b.id, b]));

  type SlotAcc = {
    courtNames: Set<string>;
    slots: { t: number; label: string; iso: string; courtId: string; courtName: string }[];
  };
  const acc = new Map<string, SlotAcc>();

  for (const s of slotData as SlotRow[]) {
    const entry = acc.get(s.booking_id) ?? { courtNames: new Set(), slots: [] };
    const courtNameVal = getCourtName(s);
    entry.courtNames.add(courtNameVal);
    const start = new Date(s.slot_start);
    entry.slots.push({
      t: start.getTime(),
      label: slotRangeLabel(s.slot_start),
      iso: s.slot_start,
      courtId: s.court_id,
      courtName: courtNameVal,
    });
    acc.set(s.booking_id, entry);
  }

  const events: CalendarEvent[] = [];

  for (const [id, data] of acc) {
    const booking = bookingMap.get(id);
    if (!booking) continue;
    const sorted = data.slots.slice().sort((a, b) => a.t - b.t);
    const earliest = new Date(sorted[0]!.t);
    events.push({
      id,
      fullName: booking.full_name,
      courts: [...data.courtNames].join(", "),
      status: booking.status,
      date: manilaDateStr(earliest),
      slotLabels: sorted.map((s) => s.label),
      slotStarts: sorted.map((s) => s.iso),
      courtSlots: sorted.map(s => ({ courtId: s.courtId, courtName: s.courtName, start: s.iso })),
      total: booking.total,
    });
  }

  events.sort((a, b) => a.date.localeCompare(b.date));
  return events;
}

export async function getCalendarBookings(
  db: Db,
  year: number,
  month: number,
): Promise<CalendarEvent[]> {
  const monthStart = manilaWallClock(
    `${year}-${String(month).padStart(2, "0")}-01`,
  );
  const monthEnd = addMonths(monthStart, 1);
  return buildEvents(db, new Date(monthStart.getTime()), new Date(monthEnd.getTime()));
}

export async function getCalendarBookingsRange(
  db: Db,
  start: string,
  end: string,
): Promise<CalendarEvent[]> {
  const rangeStart = manilaWallClock(start);
  // `end` is an inclusive Manila date, so the upper bound is the *next* day's
  // midnight; using it directly would drop that date's whole grid.
  const rangeEnd = manilaWallClock(end).getTime() + 86_400_000;
  return buildEvents(db, new Date(rangeStart.getTime()), new Date(rangeEnd));
}

export function manilaYearMonth(): { year: number; month: number } {
  const z = new TZDate(Date.now(), MANILA_TZ);
  return { year: z.getFullYear(), month: z.getMonth() + 1 };
}

export function manilaDateToday(): string {
  const z = new TZDate(Date.now(), MANILA_TZ);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${z.getFullYear()}-${pad(z.getMonth() + 1)}-${pad(z.getDate())}`;
}

export function weekStartManila(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const utcNoon = Date.UTC(y as number, (m as number) - 1, d as number, 12);
  const dow = new Date(utcNoon).getUTCDay();
  const daysToMon = dow === 0 ? -6 : 1 - dow;
  const monMs = utcNoon + daysToMon * 86_400_000;
  const dt = new Date(monMs);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export function addDaysStr(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const utcNoon = Date.UTC(y as number, (m as number) - 1, d as number, 12);
  const dt = new Date(utcNoon + n * 86_400_000);
  const pad = (x: number) => String(x).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}
