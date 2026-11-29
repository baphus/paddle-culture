import { z } from "zod";

const KEY = "pc.booking.confirmation.v1";

const confirmationSchema = z.object({
  trackingToken: z.string().regex(/^[a-f0-9]{64}$/),
  trackingCode: z.string().regex(/^[A-Z0-9]{5}$/),
  total: z.union([z.string().regex(/^\d+(?:\.\d+)?$/), z.number().nonnegative()]).transform(String),
  emailDeferred: z.boolean().optional(),
  courtNames: z.array(z.string()),
  slotStarts: z.array(z.iso.datetime({ offset: true })),
  slotGroups: z.array(z.object({
    courtId: z.string().optional(),
    courtName: z.string(),
    slotStarts: z.array(z.iso.datetime({ offset: true })),
  })),
  dateStr: z.iso.date().nullable(),
  details: z.object({
    fullName: z.string(),
    email: z.string(),
    phone: z.string(),
    paddleQty: z.number(),
    paddleHours: z.number().nullable(),
    ball: z.boolean(),
  }),
});

export type SavedConfirmation = z.infer<typeof confirmationSchema>;

export function loadConfirmation(): SavedConfirmation | null {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = confirmationSchema.safeParse(JSON.parse(raw));
    if (parsed.success) return parsed.data;
  } catch { /* Recovery is optional when browser storage is unavailable. */ }
  clearConfirmation();
  return null;
}

export function saveConfirmation(confirmation: SavedConfirmation): void {
  try { window.sessionStorage.setItem(KEY, JSON.stringify(confirmationSchema.parse(confirmation))); } catch { /* Keep the current screen usable. */ }
}

export function clearConfirmation(): void {
  try { window.sessionStorage.removeItem(KEY); } catch { /* Storage is optional. */ }
}
