import type { TotalLine } from "./pricing";
import { formatSlotRangesWithDates } from "@/lib/courts";
import { manilaDateStr } from "./slots";

export interface PriceItem {
  label: string;
  detail: string;
  amount: string;
}
export interface PriceSlot {
  courtId: string;
  courtName: string;
  slotStart: string;
}

function lineStart(line: TotalLine): string {
  return line.detail.slice(line.detail.lastIndexOf(" @ ") + 3);
}

/** Merge only adjacent hours on the same court, Manila date and charged rate. */
export function priceItems(lines: TotalLine[], slots: PriceSlot[]): PriceItem[] {
  const courtLines = lines.filter(line => line.kind === "court").sort((a, b) =>
    (a.courtId ?? "").localeCompare(b.courtId ?? "") || Date.parse(lineStart(a)) - Date.parse(lineStart(b)),
  );
  const groups: { courtId: string; court: string; rate: number; starts: string[]; cents: number }[] = [];
  for (const line of courtLines) {
    const start = lineStart(line);
    const slot = slots.find(s => s.courtId === line.courtId && Date.parse(s.slotStart) === Date.parse(start));
    if (!slot) continue;
    const previous = groups.at(-1);
    const last = previous?.starts.at(-1);
    const rate = Number(line.unitAmount);
    if (
      previous && last && previous.courtId === slot.courtId && previous.rate === rate &&
      Date.parse(start) - Date.parse(last) === 3_600_000 &&
      manilaDateStr(new Date(start)) === manilaDateStr(new Date(last))
    ) {
      previous.starts.push(start);
      previous.cents += Math.round(Number(line.amount) * 100);
    } else {
      groups.push({ courtId: slot.courtId, court: slot.courtName, rate, starts: [start], cents: Math.round(Number(line.amount) * 100) });
    }
  }
  const items = groups.map(group => ({
    label: group.court,
    detail: `${formatSlotRangesWithDates(group.starts)} · ${group.starts.length} hour${group.starts.length === 1 ? "" : "s"} × ₱${group.rate.toFixed(2)}/hour`,
    amount: (group.cents / 100).toFixed(2),
  }));
  for (const line of lines.filter(l => l.kind !== "court")) {
    items.push({
      label: line.kind === "paddle" ? "Paddle rental" : "Ball fee",
      detail: `${line.detail} · ₱${line.unitAmount}${line.kind === "paddle" ? " per paddle per hour" : " flat fee"}`,
      amount: line.amount,
    });
  }
  return items;
}

export function validPriceLines(value: unknown, total: string): TotalLine[] | null {
  if (!Array.isArray(value) || !value.length) return null;
  if (!value.every(line =>
    line && ["court", "paddle", "ball"].includes(line.kind) &&
    typeof line.detail === "string" && (line.courtId === null || typeof line.courtId === "string") &&
    typeof line.amount === "string" && /^\d+(\.\d{1,2})?$/.test(line.amount) &&
    typeof line.unitAmount === "string" && /^\d+(\.\d{1,2})?$/.test(line.unitAmount) &&
    Number.isFinite(line.qty) && line.qty > 0 &&
    (line.kind !== "court" || (typeof line.courtId === "string" && line.detail.includes(" @ ") && Number.isFinite(Date.parse(lineStart(line)))))
  )) return null;
  return value.reduce((sum, line) => sum + Math.round(Number(line.amount) * 100), 0) === Math.round(Number(total) * 100) ? value : null;
}
