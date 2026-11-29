import type { Db } from "@/db/client";
import { activityActions, activityText, type ActivityAudit } from "./activity";

const BATCH_SIZE = 500;
function escapeIlike(value: string) {
  return value.replace(/[\\%_]/g, character => `\\${character}`);
}

/** Search in bounded requests, without truncating names or putting unbounded IDs in a URL. */
export async function searchActivity(db: Db, q: string, action: string, requestedPage: number, pageSize: number) {
  const ids = new Set<string>();
  for (let from = 0; ; from += BATCH_SIZE) {
    const { data, error } = await db.from("bookings").select("id")
      .ilike("full_name", `%${escapeIlike(q)}%`).order("id").range(from, from + BATCH_SIZE - 1);
    if (error) throw new Error(error.message);
    for (const row of data ?? []) ids.add(row.id);
    if ((data?.length ?? 0) < BATCH_SIZE) break;
  }
  const term = q.toLocaleLowerCase();
  const actions = new Set(Object.entries(activityActions).filter(([, label]) => label.toLocaleLowerCase().includes(term)).map(([key]) => key));
  let total = 0;
  let rows: ActivityAudit[] = [];
  let lastPage: ActivityAudit[] = [];
  const start = (requestedPage - 1) * pageSize;
  // shortcut: text search scans audit history; move matching into SQL if venue history makes this slow.
  for (let from = 0; ; from += BATCH_SIZE) {
    let query = db.from("audit_log").select("id,actor,action,entity,entity_id,before,after,at")
      .order("at", { ascending: false }).order("id", { ascending: false });
    if (action) query = query.eq("action", action);
    const { data, error } = await query.range(from, from + BATCH_SIZE - 1);
    if (error) throw new Error(error.message);
    for (const row of (data ?? []) as ActivityAudit[]) {
      const savedName = (value: unknown) => value && typeof value === "object" && "fullName" in value ? activityText(value.fullName) : "";
      if (!(activityText(row.actor).toLocaleLowerCase().includes(term)
        || activityText(row.entity).toLocaleLowerCase().includes(term)
        || actions.has(row.action)
        || row.entity === "booking" && (ids.has(row.entity_id) || `${savedName(row.before)} ${savedName(row.after)}`.toLocaleLowerCase().includes(term)))) continue;
      if (total % pageSize === 0) lastPage = [];
      lastPage.push(row);
      if (total >= start && rows.length < pageSize) rows.push(row);
      total++;
    }
    if ((data?.length ?? 0) < BATCH_SIZE) break;
  }
  const page = Math.min(requestedPage, Math.max(1, Math.ceil(total / pageSize)));
  if (page !== requestedPage) rows = lastPage;
  return { rows, total, page };
}
