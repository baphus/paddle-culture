export type ActivityAudit = {
  id: string; actor: string; action: string; entity: string; entity_id: string;
  before: unknown; after: unknown; at: string;
};
export type ActivityBooking = {
  id: string; full_name: string; total: string | number; status: string;
  booking_slots?: { slot_start: string; courts: unknown }[];
};
export type ActivityItem = {
  id: string; actor: string; action: string; context: string; at: string;
  bookingId?: string; facts: { label: string; value: string }[];
};
const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
export function activityText(value: unknown): string {
  return typeof value === "string" ? value.replace(uuid, "[unavailable]").trim() : "";
}
export const activityActions: Record<string, string> = {
  "booking.submit": "submitted a booking", "booking.admin_create": "created an internal booking",
  "booking.create": "created a booking", "booking.approve": "approved payment",
  "booking.reject": "rejected a booking", "booking.refund": "refunded a booking",
  "booking.delete": "permanently deleted a booking", "court.create": "added a court",
  "court.status": "changed court availability", "pricing.update": "updated pricing",
  "pricing.create": "added pricing", "pricing.delete": "removed pricing",
  "hours.create": "added operating hours", "hours.delete": "removed operating hours",
  "closure.create": "blocked court time", "closure.delete": "removed a court block",
  "admin_invite.generate": "created an admin invitation", "admin_invite.use": "accepted an admin invitation",
  "admin_invite.delete": "deleted an admin invitation", "admin_profile.update": "updated their profile",
  "expense.create": "added an expense", "expense.update": "updated an expense", "expense.delete": "deleted an expense",
  "admin_user.create": "added an admin", "admin_user.deactivate": "deactivated an admin",
  "admin_user.reactivate": "reactivated an admin", "admin_user.delete": "deleted an admin",
  "hours.amount": "updated an hourly rate", "hours.update": "updated operating hours",
  "hours.quick_setup": "configured operating hours",
};
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
const money = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" });
const date = new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", day: "numeric", month: "short", year: "numeric" });
const clock = new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" });
export function projectActivity(row: ActivityAudit, booking?: ActivityBooking): ActivityItem {
  const before = record(row.before), after = record(row.after);
  const name = activityText(booking?.full_name) || activityText(after.fullName) || activityText(before.fullName);
  const context: string[] = [];
  if (row.entity === "booking") context.push(name ? `Booking for ${name}` : "Booking unavailable");
  else context.push(activityText(row.entity).replaceAll("_", " ") || "Activity");
  const slots = booking?.booking_slots ?? [];
  const courts = [...new Set(slots.map(slot => {
    const court = Array.isArray(slot.courts) ? record(slot.courts[0]) : record(slot.courts);
    return activityText(court.name);
  }).filter(Boolean))];
  if (courts.length) context.push(courts.join(", "));
  const times = slots.map(slot => new Date(slot.slot_start).getTime()).filter(Number.isFinite).sort((a, b) => a - b);
  if (times.length) {
    context.push(date.format(times[0]));
    // shortcut: summarize multiple blocks as a span; booking view retains exact slots.
    context.push(`Scheduled span: ${clock.format(times[0])}–${clock.format(times[times.length - 1] + 3600000)}`);
  }
  const facts: ActivityItem["facts"] = [];
  // Only public-facing facts: never render arbitrary audit JSON or tracking capabilities.
  const fields: [string, string][] = [["status", "Status"], ["reason", "Reason"], ["rejectReason", "Rejection reason"], ["refundReason", "Refund reason"], ["name", "Name"]];
  if (row.action.startsWith("expense.")) fields.push(["title", "Expense"], ["category", "Category"], ["paid_date", "Paid date"], ["vendor", "Vendor"], ["description", "Description"], ["notes", "Notes"]);
  if (row.action.startsWith("admin_user.")) fields.push(["email", "Admin email"]);
  if (row.action.startsWith("hours.")) fields.push(["dayOfWeek", "Day of week"], ["openTime", "Opens at"], ["closeTime", "Closes at"]);
  const scalar = (value: unknown) => typeof value === "number" || typeof value === "boolean" ? String(value) : activityText(value);
  for (const [key, label] of fields) {
    const oldValue = scalar(before[key]), newValue = scalar(after[key]);
    if (oldValue || newValue) facts.push({ label, value: oldValue && newValue && oldValue !== newValue ? `${oldValue} → ${newValue}` : newValue || oldValue });
  }
  if (/^(pricing\.|hours\.|expense\.)/.test(row.action)) {
    const key = row.action.startsWith("expense.") ? "amount_centavos" : "amount";
    const amount = (value: unknown) => (typeof value === "number" || typeof value === "string" && value.trim() !== "") && Number.isFinite(Number(value)) ? money.format(Number(value) / (key === "amount_centavos" ? 100 : 1)) : "";
    const oldValue = amount(before[key]), newValue = amount(after[key]);
    if (oldValue || newValue) facts.push({ label: "Amount", value: oldValue && newValue && oldValue !== newValue ? `${oldValue} → ${newValue}` : newValue || oldValue });
  }
  const total = after.total ?? before.total ?? booking?.total;
  if ((typeof total === "string" && total.trim() !== "" || typeof total === "number") && Number.isFinite(Number(total))) facts.push({ label: "Amount", value: money.format(Number(total)) });
  return {
    id: row.id, actor: activityText(row.actor) || "Actor unavailable",
    action: activityActions[row.action] ?? "recorded activity", context: context.join(" · "), at: row.at,
    ...(booking ? { bookingId: booking.id } : {}), facts,
  };
}
