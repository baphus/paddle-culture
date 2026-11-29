"use client";

import { useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CourtTimeline, ScheduleDateStrip } from "@/components/admin/court-timeline";
import { occupancyCourts } from "@/lib/admin/court-timeline";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatBookingDate } from "@/lib/admin/bookings";
import { formatSlotRangesWithDates } from "@/lib/courts";
import { manilaDateStr } from "@/lib/booking/slots";
import type { getDailyOccupancy, OccupancyBooking } from "@/lib/admin/occupancy";

export default function OccupancyGrid({ date, data }: { date: string; data: Awaited<ReturnType<typeof getDailyOccupancy>> }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<OccupancyBooking | null>(null);
  function changeDate(value: string) {
    if (!value) return;
    const next = new URLSearchParams(params.toString());
    next.set("occupancyDate", value);
    startTransition(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }));
  }
  const from = Date.parse(data.starts[0]!);
  return <section aria-labelledby="occupancy-title" className="min-w-0 space-y-5 rounded-xl border bg-card p-4 shadow-sm sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 id="occupancy-title" className="text-lg font-semibold">Court occupancy</h2><p className="text-sm text-muted-foreground">Daily bookings, temporary holds, and court availability.</p></div><Button type="button" variant="outline" disabled={pending} onClick={() => startTransition(() => router.refresh())}><RefreshCw className={pending ? "animate-spin motion-reduce:animate-none" : ""} /> Refresh</Button></div>
    <ScheduleDateStrip date={date} onChange={changeDate} disabled={pending} />
    <CourtTimeline date={date} from={from} to={from + 86_400_000} courts={occupancyCourts(data)} busy={pending} onBooking={id => setSelected(data.courts.flatMap(c => c.cells).find(cell => cell.booking?.id === id)?.booking ?? null)} />
    <Dialog open={selected !== null} onOpenChange={open => { if (!open) setSelected(null); }}><DialogContent><DialogHeader><DialogTitle>Booking details</DialogTitle><DialogDescription>Read-only booking information.</DialogDescription></DialogHeader>{selected && <dl className="grid gap-3 text-sm">{[["Booking code", selected.code], ["Customer", selected.name], ["Status", selected.status], ["Full time range", `${formatBookingDate(manilaDateStr(new Date(selected.starts.slice().sort()[0]!)))} · ${formatSlotRangesWithDates(selected.starts)}`]].map(([label, value]) => <div key={label} className="grid gap-1"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-medium">{value}</dd></div>)}</dl>}</DialogContent></Dialog>
  </section>;
}
