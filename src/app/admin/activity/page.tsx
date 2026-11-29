import { getDb } from "@/db/client";
import PageHeader from "@/components/admin/page-header";
import { requireAdmin } from "@/lib/admin/session";
import ActivityTimeline from "./audit-table";
import type { AuditRow } from "./columns";
import { projectActivity, type ActivityBooking } from "@/lib/admin/activity";
import { searchActivity } from "@/lib/admin/activity-search";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 20;

const PAGE_DESCRIPTION =
  "Booking updates and admin activity, in order.";

function first(v: string | string[] | undefined): string {
  return Array.isArray(v) ? (v[0] ?? "") : (v ?? "");
}

// PostgREST .or() reserves , ( ) % and \ — drop them so a search term cannot
// break the filter grammar (substring match is all this needs).
function cleanSearch(s: string): string {
  return s.replace(/[%,()\\]/g, "");
}

function escapeIlike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export default async function ActivityPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAdmin();
  const sp = await searchParams;

  const q = cleanSearch(first(sp.q).slice(0, 100));
  const action = first(sp.action).slice(0, 100);
  const requestedPage = Math.max(1, Number.parseInt(first(sp.page), 10) || 1);

  let db;
  try {
    db = getDb();
  } catch {
    return (
      <div className="space-y-6">
        <PageHeader title="Activity Logs" description={PAGE_DESCRIPTION} />
        <p className="text-sm text-muted-foreground">Database is not configured.</p>
      </div>
    );
  }

  let query = db
    .from("audit_log")
    .select("id,actor,action,entity,entity_id,before,after,at", {
      count: "exact",
    })
    .order("at", { ascending: false });
  if (action) query = query.ilike("action", `%${escapeIlike(action)}%`);

  const offset = (requestedPage - 1) * PAGE_SIZE;
  let rows: AuditRow[] = [];
  let total = 0;
  let searchPage = requestedPage;
  try {
    if (q) {
      const result = await searchActivity(db, q, action, requestedPage, PAGE_SIZE);
      rows = result.rows; total = result.total; searchPage = result.page;
    } else {
    const { data, error, count } = await query.range(
      offset,
      offset + PAGE_SIZE - 1,
    );
    if (error) throw new Error(error.message);
    rows = (data ?? []) as AuditRow[];
    total = count ?? 0;
    }
  } catch (err) {
    console.error("[activity] query failed:", err);
    return (
      <div className="space-y-6">
        <PageHeader title="Activity Logs" description={PAGE_DESCRIPTION} />
        <p className="text-sm text-muted-foreground">
          Could not load the activity log. Check your database connection and try
          again.
        </p>
      </div>
    );
  }

  const pageCount = Math.ceil(total / PAGE_SIZE);
  const page = q ? searchPage : pageCount > 0 ? Math.min(requestedPage, pageCount) : 1;

  // Out-of-range request fetched the wrong slice — re-read the clamped page.
  if (!q && page !== requestedPage) {
    const clamped = (page - 1) * PAGE_SIZE;
    const { data, error } = await query.range(clamped, clamped + PAGE_SIZE - 1);
    if (error) {
      console.error("[activity] query failed:", error.message);
      return (
        <div className="space-y-6">
          <PageHeader title="Activity Logs" description={PAGE_DESCRIPTION} />
          <p className="text-sm text-muted-foreground">
            Could not load the activity log. Check your database connection and try
            again.
          </p>
        </div>
      );
    }
    rows = (data ?? []) as AuditRow[];
  }

  const bookingIds = [...new Set(rows.filter(row => row.entity === "booking" && /^[0-9a-f-]{36}$/i.test(row.entity_id)).map(row => row.entity_id))];
  let bookings: ActivityBooking[] = [];
  if (bookingIds.length) {
    const { data, error } = await db.from("bookings")
      .select("id,full_name,total,status,booking_slots(slot_start,courts(name))").in("id", bookingIds);
    if (error) console.error("[activity] booking context unavailable:", error.message);
    else bookings = (data ?? []) as ActivityBooking[];
  }
  const byId = new Map(bookings.map(booking => [booking.id, booking]));
  const activity = rows.map(row => projectActivity(row, byId.get(row.entity_id)));

  return (
    <div className="space-y-5">
      <PageHeader title="Activity Logs" description={PAGE_DESCRIPTION} />
      <ActivityTimeline
        rows={activity}
        total={total}
        page={page}
        pageCount={pageCount}
        filters={{ q: first(sp.q).slice(0, 100), action }}
      />
    </div>
  );
}
