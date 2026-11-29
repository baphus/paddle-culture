"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CalendarDays } from "lucide-react";
import { cn } from "@/lib/utils";
import { manilaDateStr } from "@/lib/booking/slots";
import { HOUR_PX, blockLanes, scheduleDates, scheduleDateLabel, timelinePosition, type TimelineCourt } from "@/lib/admin/court-timeline";

const HOUR = 3_600_000;
const timeLabel = (time: number) => new Date(time).toLocaleTimeString("en-US", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" }).replace(":00", "").replace(" ", "");
const tones: Record<string, string> = {
  Approved: "border-blue-300 bg-blue-50 text-blue-900 hover:bg-blue-100",
  Pending: "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100",
  Hold: "border-sky-300 bg-sky-50 text-sky-900",
  Closed: "border-border bg-muted text-muted-foreground",
  Rejected: "border-rose-200 bg-rose-50 text-rose-900 hover:bg-rose-100",
  Refunded: "border-zinc-300 bg-zinc-100 text-zinc-800 hover:bg-zinc-200",
};

export function ScheduleDateStrip({ date, onChange, disabled = false }: { date: string; onChange: (date: string) => void; disabled?: boolean }) {
  return <div className="flex flex-wrap items-center justify-between gap-3">
    <div className="flex max-w-full gap-2 overflow-x-auto pb-1" aria-label="Schedule dates">
      {scheduleDates(date).map(day => <button key={day} type="button" disabled={disabled} aria-pressed={day === date} aria-label={scheduleDateLabel(day)} onClick={() => onChange(day)} className={cn("grid min-h-14 min-w-16 shrink-0 place-content-center rounded-full border px-4 text-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50", day === date ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted")}>
        <span className="text-xs">{new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })}</span><span className="text-base font-semibold tabular-nums">{day.slice(-2)}</span>
      </button>)}
    </div>
    <label className="relative flex min-h-11 items-center gap-2 rounded-xl border bg-card px-3 text-sm focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary">
      <CalendarDays className="size-4" aria-hidden="true" /><span>{scheduleDateLabel(date)}</span>
      <input type="date" aria-label="Schedule date" value={date} disabled={disabled} onChange={e => { if (e.target.value && Number.isFinite(Date.parse(`${e.target.value}T12:00:00Z`))) onChange(e.target.value); }} className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-wait" />
    </label>
  </div>;
}

export function CourtTimeline({ date, from, to, courts, onBooking, busy = false }: { date: string; from: number; to: number; courts: TimelineCourt[]; onBooking: (id: string) => void; busy?: boolean }) {
  const scroller = useRef<HTMLDivElement>(null);
  const heading = useId();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { setNow(Date.now()); const timer = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(timer); }, []);
  const current = now !== null && now >= from && now < to ? (now - from) / HOUR * HOUR_PX : null;
  useEffect(() => {
    const now = Date.now();
    const first = Math.min(...courts.flatMap(c => c.blocks.filter(b => b.bookingId).map(b => Math.max(from, b.start))));
    const target = now >= from && now < to ? now : Number.isFinite(first) ? first : from;
    scroller.current?.scrollTo({ top: Math.max(0, (target - from) / HOUR * HOUR_PX - 100) });
    // Only reset scroll on date changes, not refreshes or clock ticks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, from]);
  if (!courts.length) return <p className="py-8 text-center text-sm text-muted-foreground">No courts to show for this date.</p>;
  const lanesByBlock = new Map(courts.flatMap(court => {
    const bookings = court.blocks.filter(block => block.bookingId);
    const lanes = blockLanes(bookings);
    return bookings.map((block, i) => [block, lanes[i]!] as const);
  }));
  const hours = Array.from({ length: Math.ceil((to - from) / HOUR) }, (_, i) => from + i * HOUR);
  return <div ref={scroller} role="region" aria-label="Daily court schedule, scroll to view" aria-busy={busy} tabIndex={0} className="max-h-[650px] overflow-auto rounded-2xl border bg-card shadow-sm focus-visible:outline-2 focus-visible:outline-primary">
    <div style={{ minWidth: 80 + courts.length * 192 }}>
      <div className="sticky top-0 z-30 flex border-b bg-card">
        <div className="sticky left-0 z-40 w-20 shrink-0 border-r bg-card p-3 text-xs text-muted-foreground" id={heading}>Time</div>
        {courts.map(c => <div key={c.id} className="min-w-48 flex-1 border-r p-3 last:border-r-0"><div className="flex items-center justify-between gap-2"><strong className="truncate text-sm">{c.name}</strong><span aria-label={`${c.name} booking count`} className="rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums">{new Set(c.blocks.filter(b => b.bookingId).map(b => b.bookingId)).size}</span></div>{c.inactive && <span className="text-xs text-muted-foreground">Inactive</span>}</div>)}
      </div>
      <div className="relative flex" style={{ height: hours.length * HOUR_PX }}>
        <div className="sticky left-0 z-20 w-20 shrink-0 border-r bg-card" aria-labelledby={heading}>{hours.map((hour, i) => <span key={hour} className="absolute right-2 text-xs tabular-nums text-muted-foreground" style={{ top: i * HOUR_PX + (i === 0 ? 6 : 0), transform: i === 0 ? undefined : "translateY(-50%)" }}>{timeLabel(hour)}{manilaDateStr(new Date(hour)) !== date && <span className="block text-[10px]">+1 day</span>}</span>)}</div>
        {courts.map(c => <div key={c.id} className="relative min-w-48 flex-1 border-r last:border-r-0" style={{ backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${HOUR_PX - 1}px, var(--border) ${HOUR_PX - 1}px, var(--border) ${HOUR_PX}px)` }}>
          {c.blocks.map(block => {
            const lane = lanesByBlock.get(block) ?? { lane: 0, lanes: 1 };
            const style = { left: `calc(${lane.lane / lane.lanes * 100}% + 6px)`, right: `calc(${(1 - (lane.lane + 1) / lane.lanes) * 100}% + 6px)` };
            const p = timelinePosition(block.start, block.end, from, to);
            if (!p) return null;
            const range = `${timeLabel(block.start)}–${timeLabel(block.end)}${manilaDateStr(new Date(block.end)) !== manilaDateStr(new Date(block.start)) ? " (+1 day)" : ""}`;
            const label = `${c.name} · ${block.name} · ${range} · ${block.status}`;
            const className = cn("absolute inset-x-1.5 flex flex-col justify-center overflow-hidden rounded-xl border px-2.5 py-2 text-left text-xs", tones[block.status] ?? tones.Closed, block.bookingId ? "z-10 focus-visible:z-20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60" : "");
            const content = <><span className="flex items-center gap-2"><span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-background/70 text-[10px] font-semibold">{block.name.split(/\s+/).filter(Boolean).slice(0, 2).map(n => n[0]).join("")}</span><span className="truncate font-medium">{block.name}</span></span><span className="mt-1 truncate">{range}</span>{p.height >= 72 && <span className="mt-1 truncate">{block.status}</span>}</>;
            return block.bookingId ? <button key={block.id} type="button" disabled={busy} aria-label={label} title={label} onClick={() => onBooking(block.bookingId!)} className={className} style={{ ...style, top: p.top + 1, height: p.height - 2 }}>{content}</button> : <div key={block.id} aria-label={label} title={label} className={className} style={{ ...style, top: p.top + 1, height: p.height - 2 }}>{content}</div>;
          })}
        </div>)}
        {current !== null && <div aria-label={`Current time ${timeLabel(now!)}`} className="pointer-events-none absolute right-0 left-20 z-20 border-t-2 border-primary" style={{ top: current }}><span className="absolute -top-1.5 -left-1.5 size-3 rounded-full bg-primary ring-2 ring-background" /></div>}
      </div>
    </div>
  </div>;
}
