"use client";

import { useEffect, useState } from "react";
import { CourtTimeline, ScheduleDateStrip } from "./court-timeline";
import { occupancyCourts, slotRanges } from "@/lib/admin/court-timeline";
import { manilaWallClock } from "@/lib/booking/slots";
import type { ClosureRow } from "@/lib/admin/config";
import type { CalendarEvent } from "@/lib/admin/calendar";
import type { getDailyOccupancy } from "@/lib/admin/occupancy";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

type Occupancy = Awaited<ReturnType<typeof getDailyOccupancy>>;
export function DailyCourtSchedule({ date, onDateChange, events, closures, onBooking, detailLoading }: { date: string; onDateChange: (date: string) => void; events: CalendarEvent[]; closures: ClosureRow[]; onBooking: (id: string) => void; detailLoading: boolean }) {
  const [result, setResult] = useState<{ date: string; revision: number; data: Occupancy | null }>();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/admin/calendar/events?date=${encodeURIComponent(date)}`, { cache: "no-store", signal: controller.signal })
      .then(response => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.json() as Promise<Occupancy>; })
      .then(data => { if (!controller.signal.aborted) setResult({ date, revision, data }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ date, revision, data: null }); });
    return () => controller.abort();
  }, [date, revision, events]);
  const current = result?.date === date && result.revision === revision ? result : null;
  const from = manilaWallClock(date).getTime(), to = from + 86_400_000;
  const courts = current?.data ? occupancyCourts(current.data) : [];
  // Keep historical calendar statuses visible without making them live occupancy.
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
  return <section aria-label="Daily court schedule" className="min-w-0 space-y-5 p-4 sm:p-5">
    <ScheduleDateStrip date={date} onChange={onDateChange} />
    {!current ? <Skeleton className="h-[520px]" /> : !current.data ? <div role="alert" className="space-y-3 py-8 text-center"><p className="text-sm text-destructive">Court schedule unavailable. Try loading it again.</p><Button type="button" variant="outline" onClick={() => setRevision(r => r + 1)}>Retry</Button></div> : <CourtTimeline date={date} from={from} to={to} courts={courts} onBooking={onBooking} busy={detailLoading} />}
  </section>;
}
