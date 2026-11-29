import type { Db } from "@/db/client";
import { validPriceLines } from "./price-items";

/** Audit snapshot survives outbox retention; older bookings may have only an outbox snapshot. */
export async function savedPricing(db: Db, bookingId: string, total: string) {
  const { data: audit, error } = await db.from("audit_log").select("after").eq("entity_id", bookingId).in("action", ["booking.submit", "booking.admin_create"]).order("at", { ascending: true }).limit(1);
  if (error) throw new Error("Could not load original booking pricing.");
  const snapshot = validPriceLines(audit?.[0]?.after?.lines, total);
  if (snapshot) return snapshot;
  const { data, error: outboxError } = await db.from("email_outbox").select("payload").eq("booking_id", bookingId);
  if (outboxError) throw new Error("Could not load original booking pricing.");
  for (const row of data ?? []) {
    const lines = validPriceLines(row.payload?.lines, total);
    if (lines) return lines;
  }
  return null;
}
