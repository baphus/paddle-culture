import { getDb } from "@/db/client";
import { BOOKING_STATUSES, listBookings } from "@/lib/admin/bookings";
import { requireAdmin } from "@/lib/admin/session";
import PageHeader from "@/components/admin/page-header";
import BookingsTable from "./bookings-table";
import OccupancyGrid from "./occupancy-grid";
import { getDailyOccupancy } from "@/lib/admin/occupancy";
import { manilaDateToday } from "@/lib/admin/calendar";

export const dynamic = "force-dynamic";

const PAGE_DESCRIPTION =
  "Review, filter, and manage every court booking.";

function first(v: string | string[] | undefined): string {
  return Array.isArray(v) ? (v[0] ?? "") : (v ?? "");
}

export default async function BookingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAdmin();
  const sp = await searchParams;

  const q = first(sp.q).slice(0, 100);
  const rawStatus = first(sp.status);
  const status = (BOOKING_STATUSES as readonly string[]).includes(rawStatus)
    ? rawStatus
    : "all";
  const from = first(sp.from).slice(0, 10);
  const to = first(sp.to).slice(0, 10);
  // The booking a notification pointed at — highlights + scrolls to its row.
  const rawFocus = first(sp.focus);
  const focus = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawFocus) ? rawFocus : "";
  const requestedPage = Math.max(1, Number.parseInt(first(sp.page), 10) || 1);
  const rawOccupancyDate = first(sp.occupancyDate);
  const parsedDate = new Date(`${rawOccupancyDate}T00:00:00Z`);
  const occupancyDate = /^\d{4}-\d{2}-\d{2}$/.test(rawOccupancyDate) && !Number.isNaN(parsedDate.getTime()) && parsedDate.toISOString() === `${rawOccupancyDate}T00:00:00.000Z` ? rawOccupancyDate : manilaDateToday();

  let db;
  try {
    db = getDb();
  } catch {
    return (
      <div className="space-y-6">
        <PageHeader title="Bookings" description={PAGE_DESCRIPTION} />
        <p className="text-sm text-muted-foreground">Database is not configured.</p>
      </div>
    );
  }

  let result: Awaited<ReturnType<typeof listBookings>>;
  try {
    result = await listBookings(db, {
      q,
      status,
      from,
      to,
      page: requestedPage,
      focusId: focus || undefined,
    });
  } catch (err) {
    console.error("[bookings] listBookings failed:", err);
    return (
      <div className="space-y-6">
        <PageHeader title="Bookings" description={PAGE_DESCRIPTION} />
        <p className="text-sm text-muted-foreground">
          Could not load bookings. Check your database connection and try again.
        </p>
      </div>
    );
  }

  const { rows, page, totalPages } = result;
  let occupancy: Awaited<ReturnType<typeof getDailyOccupancy>> | null = null;
  try {
    occupancy = await getDailyOccupancy(db, occupancyDate);
  } catch (err) {
    console.error("[bookings] occupancy failed:", err);
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Bookings" description={PAGE_DESCRIPTION} />
      <BookingsTable
        rows={rows}
        page={page}
        pageCount={totalPages}
        filters={{ q, status, from, to }}
        occupancyDate={occupancyDate}
        focusId={focus}
        newBookingHref="/admin/bookings/new"
      />
      {occupancy ? <OccupancyGrid date={occupancyDate} data={occupancy} /> : <p className="rounded-xl border p-4 text-sm text-destructive">Could not load daily occupancy. Refresh the page to try again.</p>}
    </div>
  );
}
