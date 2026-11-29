"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleCheck, ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AdminFilterDropdown, FilterGroupSection } from "@/components/admin/admin-filter-dropdown";
import { activityActions, type ActivityItem } from "@/lib/admin/activity";
import { formatAt, formatDayHeader, formatClock } from "./columns";

export interface AuditFilters { q: string; action: string }
export default function ActivityTimeline({ rows, page, pageCount, total, filters }: {
  rows: ActivityItem[]; page: number; pageCount: number; total: number; filters: AuditFilters;
}) {
  const router = useRouter();
  const [q, setQ] = useState(filters.q);
  function href(next: Partial<AuditFilters> & { page?: number }) {
    const merged = { ...filters, ...next };
    const params = new URLSearchParams();
    if (merged.q) params.set("q", merged.q);
    if (merged.action) params.set("action", merged.action);
    if (next.page && next.page > 1) params.set("page", String(next.page));
    return `/admin/activity${params.size ? `?${params}` : ""}`;
  }
  const groups = new Map<string, ActivityItem[]>();
  for (const row of rows) {
    const day = formatDayHeader(row.at);
    const events = groups.get(day) ?? [];
    events.push(row); groups.set(day, events);
  }
  return <div className="space-y-5">
    <div className="flex flex-wrap items-end gap-2">
      <form role="search" aria-label="Search activity" onSubmit={event => { event.preventDefault(); router.push(href({ q: q.trim() })); }}>
        <label htmlFor="activity-search" className="grid gap-1 text-sm font-medium">Search activity
          <Input id="activity-search" type="search" value={q} onChange={event => setQ(event.target.value)} maxLength={100} placeholder="Name or activity" autoComplete="off" aria-describedby="activity-search-hint" className="w-64 max-w-full" />
        </label>
        <span id="activity-search-hint" className="sr-only">Press Enter to search.</span>
      </form>
      <AdminFilterDropdown label={filters.action ? "Filters (1)" : "Filters"} onApply={values => router.push(href({ action: values.action ?? "" }))} onReset={() => router.push(href({ action: "" }))}>
        <FilterGroupSection title="Action">
          <label htmlFor="activity-action" className="sr-only">Action</label>
          <select id="activity-action" name="action" defaultValue={filters.action} className="h-9 w-full rounded-md border bg-background px-3 text-sm">
            <option value="">All actions</option>
            {filters.action && !activityActions[filters.action] && <option value={filters.action}>Other activity</option>}
            {Object.entries(activityActions).map(([value, label]) => <option key={value} value={value}>{label.charAt(0).toUpperCase() + label.slice(1)}</option>)}
          </select>
        </FilterGroupSection>
      </AdminFilterDropdown>
      {(filters.q || filters.action) && <Button variant="ghost" onClick={() => { setQ(""); router.push("/admin/activity"); }}>Clear filters</Button>}
    </div>
    <section aria-labelledby="recorded-activity" className="rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="recorded-activity" className="text-lg font-semibold">Recorded activity</h2>
        <p className="text-xs text-muted-foreground">Newest first · Asia/Manila</p>
      </div>
      {rows.length === 0 && <p className="py-10 text-center text-sm text-muted-foreground">No activity matches these filters. Try another name or clear filters.</p>}
      {[...groups].map(([day, events]) => <section key={day} className="mt-6">
        <h3 className="mb-4 text-sm font-semibold">{day}</h3>
        <ol className="list-none">
          {events.map(row => <li key={row.id} className="relative pb-6 pl-10 before:absolute before:bottom-1 before:left-3.5 before:top-9 before:w-px before:bg-border last:before:hidden">
            <span aria-hidden="true" className="absolute left-0 top-0 grid size-7 place-items-center rounded-full border bg-muted text-muted-foreground"><CircleCheck className="size-3.5" /></span>
            <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
              <p className="min-w-0 break-words text-sm"><span className="font-semibold">{row.actor}</span> {row.action}.</p>
              <time dateTime={row.at} className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatClock(row.at)}</time>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{row.context}</p>
            <div className="mt-1 flex flex-wrap items-start gap-x-4 gap-y-1">
              {row.bookingId && <Link href={`/admin/bookings?focus=${encodeURIComponent(row.bookingId)}`} className="py-1 text-xs underline underline-offset-4">View booking</Link>}
              <details className="min-w-0 flex-1 text-xs">
                <summary className="w-fit cursor-pointer py-1 text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring">Activity details</summary>
                <dl className="mt-2 space-y-2 rounded-md bg-muted/60 p-3">
                  <div><dt className="text-muted-foreground">Recorded at</dt><dd>{formatAt(row.at)} GMT+8</dd></div>
                  {row.facts.map((fact, index) => <div key={index}><dt className="text-muted-foreground">{fact.label}</dt><dd className="break-words">{fact.value}</dd></div>)}
                  {!row.facts.length && <div><dt className="text-muted-foreground">Changes</dt><dd>Detailed changes not recorded.</dd></div>}
                </dl>
              </details>
            </div>
          </li>)}
        </ol>
      </section>)}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-xs text-muted-foreground">
        <span>{total ? `${(page - 1) * 20 + 1}–${Math.min(page * 20, total)} of ${total}` : "0 activities"}</span>
        {pageCount > 1 && <div className="flex items-center gap-2">
          <span>Page {page} of {pageCount}</span>
          <Button variant="outline" size="icon-sm" disabled={page <= 1} onClick={() => router.push(href({ page: page - 1 }))}><ChevronLeftIcon className="size-4" /><span className="sr-only">Previous page</span></Button>
          <Button variant="outline" size="icon-sm" disabled={page >= pageCount} onClick={() => router.push(href({ page: page + 1 }))}><ChevronRightIcon className="size-4" /><span className="sr-only">Next page</span></Button>
        </div>}
      </div>
    </section>
  </div>;
}
