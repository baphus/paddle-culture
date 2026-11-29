import { TZDate } from "@date-fns/tz";
import { DollarSign, ReceiptText, TrendingUp, CalendarDays } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatCard, STAT_CARD_GRID } from "@/components/admin/stat-card";
import { FinanceChart } from "@/components/admin/finance-chart";
import { getDb } from "@/db/client";
import { getFinanceReport, normalizeFinanceRange } from "@/lib/admin/finance";
import { EXPENSES_PAGE_SIZE, listExpenses, listExpensesForExport } from "@/lib/admin/expenses";
import AdminPagination from "@/components/admin/admin-pagination";
import { formatBookingDate, formatPesosFromCents, getFinanceExportBookings } from "@/lib/admin/bookings";
import { ExpenseActions, FinanceExport, FinanceFilters } from "./finance-controls";

export const dynamic = "force-dynamic";
function today() { const d = new TZDate(Date.now(), "Asia/Manila"); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; }
function first(value: string | string[] | undefined) { return Array.isArray(value) ? value[0] ?? "" : value ?? ""; }
export default async function FinancePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams; const now = today();
  const { from, to } = normalizeFinanceRange(first(params.from), first(params.to), now);
  try {
    const db = getDb(); const category = first(params.category); const q = first(params.q);
    const expenseFilters = [category && `category "${category}"`, q && `search "${q}"`].filter(Boolean).join(", ");
    const [report, expenses, exportExpenses, exportBookings] = await Promise.all([getFinanceReport(db, from, to), listExpenses(db, { from, to, category, q, page: Number(first(params.page)) || 1 }), listExpensesForExport(db, { from, to, category, q }), getFinanceExportBookings(db, from, to)]);
    const expensePageHref = (page: number) => {
      const query = new URLSearchParams({ from, to });
      if (category) query.set("category", category);
      if (q) query.set("q", q);
      if (page > 1) query.set("page", String(page));
      return `/admin/finance?${query}`;
    };
    return <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-semibold tracking-tight">Finance</h1><p className="mt-1 text-sm text-muted-foreground">Showing {formatBookingDate(from)} – {formatBookingDate(to)} · Revenue counted when approved{expenseFilters ? ` · Expense list: ${expenseFilters}` : ""}</p></div><div className="flex flex-wrap gap-2"><FinanceFilters from={from} to={to} category={first(params.category)} q={first(params.q)} today={now} /><FinanceExport bookings={exportBookings} expenses={exportExpenses} period={`${formatBookingDate(from)} – ${formatBookingDate(to)}`} generated={formatBookingDate(now)} range={`${from}_${to}`} /><ExpenseActions today={now} /></div></header>
      <div className={STAT_CARD_GRID}><StatCard label="Booking Revenue" value={formatPesosFromCents(report.revenueCents)} icon={DollarSign} subtitle="Approved in this range, counted on approval date" /><StatCard label="Expenses" value={formatPesosFromCents(report.expenseCents)} icon={ReceiptText} subtitle="Total recorded paid expenses" /><StatCard label="Net Profit" value={formatPesosFromCents(report.profitCents)} icon={TrendingUp} subtitle="Booking Revenue − Expenses" /><StatCard label="Booking Count" value={String(report.bookings)} icon={CalendarDays} subtitle="Approved in this range" /></div>
      <Card><CardHeader><CardTitle>Revenue and profit trend</CardTitle><CardDescription>Daily, weekly, or monthly totals based on the selected range.</CardDescription></CardHeader><CardContent><FinanceChart days={report.days} /></CardContent></Card>
      <Card><CardHeader><CardTitle>Expenses</CardTitle><CardDescription>Newest paid expenses in the selected reporting period.</CardDescription></CardHeader><CardContent>{expenses.rows.length ? <div className="divide-y">{expenses.rows.map((e) => <div key={e.id} className="flex items-center justify-between gap-4 py-3 text-sm"><div className="min-w-0"><p className="font-medium">{e.title}</p><p className="text-muted-foreground">{e.paidDate} · {e.category}{e.vendor ? ` · ${e.vendor}` : ""}</p></div><div className="flex items-center gap-4"><p className="font-medium">{formatPesosFromCents(e.amountCentavos)}</p><ExpenseActions expense={e} today={now} /></div></div>)}</div> : <p className="py-8 text-center text-sm text-muted-foreground">No expenses recorded for this period.</p>}<AdminPagination page={expenses.page} totalPages={expenses.totalPages} total={expenses.total} hrefFor={expensePageHref} rangeLabel={`showing ${(expenses.page - 1) * EXPENSES_PAGE_SIZE + 1}–${(expenses.page - 1) * EXPENSES_PAGE_SIZE + expenses.rows.length}`} className="mt-4" /></CardContent></Card>
    </div>;
  } catch { return <div><h1 className="text-2xl font-semibold">Finance</h1><p className="mt-2 text-sm text-muted-foreground">Finance data is unavailable until the latest SQL files have been applied.</p></div>; }
}
