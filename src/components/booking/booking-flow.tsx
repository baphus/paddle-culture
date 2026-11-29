"use client";

import { CustomerName } from "@/components/customer-avatar";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Calendar,
  Check,
  CreditCard,
  ClipboardCheck,
  Receipt,
  Sparkles,
  Timer,
  User,
  ArrowLeft,
} from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatCountdown, formatSummaryDateRange, formatSlotRangesWithDates, type CourtOption, type CourtSlotGroup } from "@/lib/courts";
import { calculatePaddleRentalTotal, courtRateForSlot, FALLBACK_RATES, peso, type DisplayRates } from "@/lib/pricing-display";
import { cn } from "@/lib/utils";
import { clearDraft, loadDraft, newOwnerToken, saveDraft, type BookingDraft, type PaymentDraft } from "@/lib/booking/draft";
import { HOLD_GRACE_MINUTES } from "@/lib/booking/constants";
import ConfirmationStep from "./confirmation-step";
import { clearConfirmation, loadConfirmation, saveConfirmation, type SavedConfirmation } from "@/lib/booking/confirmation-recovery";
import DetailsForm, { type DetailsValues } from "./details-form";
import PaymentStep from "./payment-step";
import Step1DateTime, { type HoldState } from "./step1-date-time";
import {
  BookingSummaryDesktop,
  BookingSummaryMobile,
  type SummaryAdvance,
  type SummaryData,
} from "./booking-summary-panel";

type Step = "select" | "details" | "review" | "payment" | "confirmation";

interface StepItem {
  id: Step;
  number: number;
  label: string;
  description: string;
  icon: typeof Calendar;
}

const STEPS_LOCAL: StepItem[] = [
  {
    id: "select",
    number: 1,
    label: "Book",
    description: "Choose court & hours",
    icon: Calendar,
  },
  {
    id: "details",
    number: 2,
    label: "Details",
    description: "Contact info",
    icon: User,
  },
  {
    id: "review",
    number: 3,
    label: "Review",
    description: "Confirm your booking details",
    icon: ClipboardCheck,
  },
  {
    id: "payment",
    number: 4,
    label: "Payment",
    description: "GCash / Bank transfer",
    icon: CreditCard,
  },
  {
    id: "confirmation",
    number: 5,
    label: "Confirmed",
    description: "Tracking pass & code",
    icon: Receipt,
  },
];

function HoldTimerBar({
  deadlineMs,
  onExpired,
}: {
  deadlineMs: number;
  onExpired: () => void;
}) {
  const [remaining, setRemaining] = useState(() => deadlineMs - Date.now());
  const firedRef = useRef(false);

  useEffect(() => {
    firedRef.current = false;
    const interval = setInterval(() => {
      const rem = deadlineMs - Date.now();
      setRemaining(rem);
      if (rem <= 0 && !firedRef.current) {
        firedRef.current = true;
        onExpired();
      }
    }, 500);
    return () => clearInterval(interval);
  }, [deadlineMs, onExpired]);

  const urgent = remaining < 120_000;

  return (
    <div
      role="timer"
      aria-live="polite"
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs sm:text-sm font-semibold transition-all",
        urgent
          ? "border-error/40 bg-error/10 text-error animate-pulse"
          : "border-line-warm/80 bg-white/90 text-ink shadow-xs",
      )}
    >
      <div className="flex items-center gap-2">
        <Timer className={cn("size-4", urgent ? "text-error" : "text-flame")} />
        <span>
          Slots held! Complete your booking in{" "}
          <strong className={cn("font-extrabold", urgent ? "text-error" : "text-flame")}>
            {formatCountdown(remaining)}
          </strong>
        </span>
      </div>
      <span className="text-[11px] font-normal text-warm-muted">
        We never submit automatically · your selection is protected while timer runs
      </span>
    </div>
  );
}

export default function BookingFlow({
  initialCourts,
  initialRates = FALLBACK_RATES,
}: {
  initialCourts: CourtOption[];
  initialRates?: DisplayRates;
}) {
  const [courts, setCourts] = useState<CourtOption[]>(initialCourts);
  const [rates, setRates] = useState<DisplayRates>(initialRates);

  // Draft state is browser-only. Start with the same state during SSR and the
  // browser's hydration pass, then restore it in an effect before showing the
  // interactive flow.
  const [restoredDraft, setRestoredDraft] = useState<BookingDraft | null>(null);
  const [ready, setReady] = useState(false);
  // A draft may only re-enter the flow at or beyond the details step if it
  // carries everything those steps render. Anything less falls back to the
  // booking grid (with the details kept), never to a blank screen. Holds only
  // exist once payment is in play, so details/review never require one.
  const restoredStep: Step = (() => {
    const d = restoredDraft;
    if (!d) return "select";
    if (d.step === "payment" && d.hold && d.details && d.idempotencyKey) return "payment";
    if (d.step === "review" && d.details) return "review";
    if (d.step === "details" && d.details) return "details";
    return "select";
  })();
  const [resumedNotice, setResumedNotice] = useState<string | null>(null);

  // Wizard state
  const [step, setStep] = useState<Step>(restoredStep);
  const [hold, setHold] = useState<HoldState | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [courtIds, setCourtIds] = useState<string[]>(() =>
    initialCourts.length > 0 ? [initialCourts[0].id] : [],
  );
  const [selectedSlots, setSelectedSlots] = useState<string[]>([]);
  // Per-court slot attribution — kept for display only (summary + invoice);
  // pricing and hold/submit payloads stay keyed off the flat arrays above.
  const [slotGroups, setSlotGroups] = useState<CourtSlotGroup[]>(
    [],
  );
  // Equipment — live from step 1 panel 4, pre-fills DetailsForm
  const [livePaddleQty, setLivePaddleQty] = useState(0);
  const [liveBall, setLiveBall] = useState(false);
  const [details, setDetails] = useState<DetailsValues | null>(null);
  const [payment, setPayment] = useState<PaymentDraft>({ methodId: "gcash", proof: null });
  const [idempotencyKey, setIdempotencyKey] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // True while the review step is POSTing /api/holds to start the 10-minute window.
  const [holdingForPayment, setHoldingForPayment] = useState(false);
  const [reviewedEmail, setReviewedEmail] = useState<string | null>(null);
  const [focusEmail, setFocusEmail] = useState(false);
  const canContinueToPayment = !!details?.email && reviewedEmail === details.email && !holdingForPayment;
  // Back-from-details confirm: a live hold is about to be released.
  const [confirmReleaseOpen, setConfirmReleaseOpen] = useState(false);
  const [result, setResult] = useState<SavedConfirmation | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Stable per-tab capability that ties this browsing session to its holds.
  // Stable across reloads is the whole point — it is what a refreshed page
  // uses to reclaim its own slots.
  const [ownerToken, setOwnerToken] = useState("");

  useEffect(() => {
    const confirmation = loadConfirmation();
    if (confirmation) {
      setResult(confirmation);
      setOwnerToken(newOwnerToken());
      setStep("confirmation");
      setReady(true);
      return;
    }
    const draft = loadDraft();
    setRestoredDraft(draft);
    setOwnerToken(draft?.ownerToken ?? newOwnerToken());
    if (draft) {
      setHold(draft.hold);
      setSelectedDate(draft.selectedDate);
      const known = new Set(initialCourts.map((court) => court.id));
      const validCourtIds = draft.courtIds.filter((id) => known.has(id));
      setCourtIds(validCourtIds.length > 0 ? validCourtIds : initialCourts.slice(0, 1).map((court) => court.id));
      setSelectedSlots(draft.selectedSlots);
      setSlotGroups(draft.slotGroups ?? []);
      setLivePaddleQty(draft.paddleQty);
      setLiveBall(draft.ball);
      setDetails(draft.details);
      setPayment(draft.payment ?? { methodId: "gcash", proof: null });
      setIdempotencyKey(draft.idempotencyKey);
      const draftStep = draft.step === "review" && draft.details
        ? "review"
        : draft.step === "details" && draft.details
          ? "details"
          : draft.step === "payment" && draft.hold && draft.details && draft.idempotencyKey
            ? "payment"
            : "select";
      setResumedNotice(draft.details
        ? draftStep !== "select"
          ? "We restored your booking — nothing was lost."
          : "Welcome back — your details are saved. Re-confirm your slots to continue."
        : null);      setStep(draftStep);
    }
    setReady(true);
  }, [initialCourts]);
  // Latest step for callbacks created once (the hold timer's onExpired).
  const stepRef = useRef<Step>(step);
  stepRef.current = step;

  // A completed booking is recovered separately, never as a payment draft.
  useEffect(() => {
    if (!ready || step === "confirmation") return;
    saveDraft({
      v: 1,
      ownerToken,
      step,
      hold,
      selectedDate,
      courtIds,
      selectedSlots,
      slotGroups,
      paddleQty: livePaddleQty,
      ball: liveBall,
      details,
      payment,
      idempotencyKey,
    });
  }, [
    step,
    ownerToken,
    hold,
    selectedDate,
    courtIds,
    selectedSlots,
    slotGroups,
    livePaddleQty,
    liveBall,
    details,
    payment,
    idempotencyKey,
    ready,
  ]);

  // Refresh courts and pricing live. The page already SSR'd both, so only
  // fetch when the server handed us the empty/failed fallback — otherwise
  // these two requests on every mount buy nothing.
  const needsCourtRefresh = initialCourts.length === 0;
  // Value compare, not reference — a genuinely loaded rate card never equals
  // the fallback on all four fields.
  const needsRateRefresh =
    initialRates.morning === FALLBACK_RATES.morning &&
    initialRates.evening === FALLBACK_RATES.evening &&
    initialRates.paddle === FALLBACK_RATES.paddle &&
    initialRates.ball === FALLBACK_RATES.ball;

  useEffect(() => {
    if (!needsCourtRefresh) return;
    fetch("/api/courts")
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { courts?: CourtOption[] } | null) => {
        if (b?.courts && b.courts.length > 0) {
          setCourts(b.courts);
          setCourtIds((prev) =>
            prev.length > 0
              ? prev.filter((id) => b.courts!.some((c) => c.id === id))
              : [b.courts![0].id],
          );
        }
      })
      .catch(() => {});
  }, [needsCourtRefresh]);

  useEffect(() => {
    if (!needsRateRefresh) return;
    fetch("/api/pricing")
      .then((r) => (r.ok ? r.json() : null))
      .then((b: DisplayRates | null) => {
        if (
          b &&
          [b.morning, b.evening, b.paddle, b.ball].every(
            (n) => typeof n === "number" && Number.isFinite(n) && n > 0,
          )
        ) {
          setRates({
            morning: b.morning,
            evening: b.evening,
            paddle: b.paddle,
            ball: b.ball,
            courtRates: b.courtRates ?? [],
            currency: "PHP",
          });
        }
      })
      .catch(() => {});
  }, [needsRateRefresh]);

  /** Refresh the hold after POST /api/holds/reclaim handed it back. */
  const handleHoldReclaimed = useCallback(
    (refreshed: { tokens: string[]; deadlineMs: number; expiresAt: string }) => {
      setHold((prev) =>
        prev
          ? {
              ...prev,
              tokens: refreshed.tokens,
              deadlineMs: refreshed.deadlineMs,
              expiresAt: refreshed.expiresAt,
            }
          : prev,
      );
      setError(null);
    },
    [],
  );

  // A draft can be restored with a hold that has already lapsed — the customer
  // was away longer than the 10-minute window. On the payment step, try to
  // revive it silently (same rules as the explicit button) so they land back
  // mid-payment with working slots. Anywhere else the hold is simply dropped:
  // "Continue to Payment" creates a fresh hold, so no reclaim dance is needed.
  const restoredRan = useRef(false);
  useEffect(() => {
    if (!ready || restoredRan.current) return;
    restoredRan.current = true;
    const restoredHold = restoredDraft?.hold;
    if (!restoredHold || !restoredDraft?.details) return;
    if (new Date(restoredHold.expiresAt).getTime() > Date.now()) return;
    if (stepRef.current !== "payment") {
      setHold(null);
      return;
    }
    setStep("payment");
    void fetch("/api/holds/reclaim", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ownerToken: restoredDraft.ownerToken,
        holdTokens: restoredHold.tokens,
      }),
    })
      .then(async (res) => {
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as
            | { error?: { code?: string } }
            | null;
          const code = body?.error?.code;
          if (code === "SLOT_TAKEN" || code === "RECLAIM_EXPIRED" || code === "HOLD_NOT_FOUND") {
            setHold(null);
            setSelectedSlots([]);
            setSlotGroups([]);
            setError("Your slots are no longer available. Choose available times again. Your details and uploaded receipt are saved; a payment alone is not a booking confirmation.");
            setStep("select");
          } else {
            setError("Could not restore your slots. Check your connection and try again.");
          }
          return;
        }
        const body = (await res.json()) as {
          holds: { holdToken: string }[];
          expiresAt: string;
          deadlineMs: number;
        };
        handleHoldReclaimed({
          tokens: body.holds.map((h) => h.holdToken),
          deadlineMs: body.deadlineMs,
          expiresAt: body.expiresAt,
        });
        toast.success("Welcome back — your slots are held again. Finish your booking below.", {
          duration: 8000,
        });
      })
      .catch(() => {
        // Offline: leave the payment step up; the restore button is there.
      });
  }, [ready, restoredDraft, handleHoldReclaimed]);

  /**
   * Step 1 reset its attempt (Back, Cancel, Clear, date change). The wizard
   * mirrors that state for the summary, so it has to drop it here too — a
   * summary still listing a date and a total after someone hit Back would offer
   * to book hours they just walked away from. An empty court list is what makes
   * the summary disappear entirely.
   */
  const handleClearSelection = useCallback(
    (opts?: { keepDate?: boolean }) => {
      setSelectedSlots([]);
      setSlotGroups([]);
      setCourtIds([]);
      if (opts?.keepDate) return;
      setSelectedDate(null);
      setLivePaddleQty(0);
      setLiveBall(false);
    },
    [],
  );

  const handleHoldExpired = useCallback(() => {
    // On the payment step the customer is mid-payment: money may already be on
    // its way. Do NOT wipe their hold and dump them at step 1 — payment
    // shows a "hold my slots again" restore instead (POST
    // /api/holds/reclaim), which keeps their details, proof and timer alive.
    if (stepRef.current === "payment") {
      toast.error("Your hold ran out. Restore your slots to finish — we kept your payment proof.", {
        duration: 8000,
      });
      return;
    }
    // On review the hold can simply be re-created by continuing to payment,
    // so there is no need to yank them back to step 1.
    setHold(null);
    setError(null);
  }, []);

  const handleContinueToDetails = useCallback(
    (newCourtIds: string[], newSlots: string[], date: string, paddleQty = 0, ball = false, groups: CourtSlotGroup[] = []) => {
      setError(null);
      setCourtIds(newCourtIds);
      setSelectedSlots(newSlots);
      setSlotGroups(groups);
      setSelectedDate(date);
      setLivePaddleQty(paddleQty);
      setLiveBall(ball);
      setStep("details");
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [],
  );

  /** Called on every live change in step 1 — keeps summary in sync before hold */
  const handleLiveUpdate = useCallback(
    (update: { courtIds: string[]; selectedDate: string | null; selectedSlots: string[]; paddleQty: number; ball: boolean; slotGroups: CourtSlotGroup[] }) => {
      setCourtIds(update.courtIds);
      setSelectedDate(update.selectedDate);
      setSelectedSlots(update.selectedSlots);
      setSlotGroups(update.slotGroups);
      setLivePaddleQty(update.paddleQty);
      setLiveBall(update.ball);
    },
    [],
  );

  const releaseHold = useCallback((holdToRelease: HoldState | null) => {
    if (!holdToRelease) return Promise.resolve();
    return fetch("/api/holds", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ holdTokens: holdToRelease.tokens }),
      keepalive: true,
    })
      .then(() => undefined)
      .catch(() => undefined); // best-effort: an unreleased hold just expires on its own
  }, []);

  /**
   * Review → payment: the moment the customer's slots actually get held. The
   * 10-minute window starts here, as they head off to pay — not during step 1
   * browsing, where a hold would expire long before reaching payment.
   */
  const handleContinueToPayment = useCallback(async () => {
    // Coming back from payment with a still-live hold: skip re-holding.
    if (hold && new Date(hold.expiresAt).getTime() > Date.now()) {
      setStep("payment");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (slotGroups.length === 0) {
      toast.error("No slots selected — pick your times again.");
      setStep("select");
      return;
    }
    setHoldingForPayment(true);
    try {
      // One POST per distinct slot set; courts sharing the same hours batch
      // together so the hold rows are exactly the picked (court, slot) pairs.
      const grouped = new Map<string, string[]>();
      for (const group of slotGroups) {
        if (!group.courtId) continue;
        const key = [...group.slotStarts].sort().join(",");
        const list = grouped.get(key);
        if (list) list.push(group.courtId);
        else grouped.set(key, [group.courtId]);
      }
      const allTokens: string[] = [];
      let deadlineMs = 0;
      let expiresAt = "";
      for (const [slotsKey, groupCourts] of grouped) {
        const res = await fetch("/api/holds", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            courtIds: groupCourts.sort(),
            slotStarts: slotsKey.split(",").sort(),
            ownerToken,
          }),
        });
        if (!res.ok) {
          // A later group failed — free the holds this attempt already created.
          void fetch("/api/holds", {
            method: "DELETE",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ holdTokens: allTokens }),
            keepalive: true,
          }).catch(() => {});
          const body = (await res.json().catch(() => null)) as
            | { error?: { code?: string; message?: string } }
            | null;
          const msg =
            body?.error?.code === "SLOT_TAKEN"
              ? "Someone took one of your slots while you reviewed. Please go back and pick a different time."
              : body?.error?.message ?? "Could not hold those slots. Check your connection and retry.";
          setError(msg);
          toast.error(msg, { duration: 8000 });
          return;
        }
        const body = (await res.json()) as {
          holds: Array<{ holdToken: string }>;
          expiresAt: string;
          deadlineMs: number;
        };
        allTokens.push(...body.holds.map((h) => h.holdToken));
        deadlineMs = body.deadlineMs;
        expiresAt = body.expiresAt;
      }
      setError(null);
      setHold({
        tokens: allTokens,
        deadlineMs,
        expiresAt,
        courtIds: slotGroups
          .map((g) => g.courtId)
          .filter((id): id is string => !!id)
          .sort(),
        slotStarts: slotGroups.flatMap((g) => g.slotStarts).sort(),
        ownerToken,
      });
      setIdempotencyKey((key) => key ?? crypto.randomUUID());
      toast.success("Slots held for 10 minutes — complete your payment before the timer ends.");
      setStep("payment");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      const msg = "Could not hold those slots. Check your connection and retry.";
      setError(msg);
      toast.error(msg);
    } finally {
      setHoldingForPayment(false);
    }
  }, [hold, slotGroups, ownerToken, releaseHold]);

  // Returning from details to step 1. A hold may be live if the customer
  // reached payment and then navigated back: review → details → select.
  // Release it and WAIT for the DELETE to land before re-mounting step 1:
  // step 1 fires /api/availability/month on mount, and if that request beats
  // the release the customer's own still-held slots come back as "held" and
  // become unselectable. Keeping the date drops them straight onto the time
  // grid instead of the date picker. If no hold exists (e.g. they never
  // reached payment) releaseHold resolves immediately.
  const returnToTimeSlots = useCallback(async () => {
    if (hold) {
      await releaseHold(hold);
      setHold(null);
    }
    handleClearSelection({ keepDate: true });
    setStep("select");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [hold, handleClearSelection, releaseHold]);

  // Back from details to slots. Walking away from a LIVE hold hands those
  // slots back to everyone else, so confirm first — a single mis-click on
  // "Back to Slots" should not silently surrender a reservation the customer
  // may have waited for. With no hold (the common case: they came straight
  // from step 1) there is nothing to lose, so go straight through.
  const handleBackToSlots = useCallback(() => {
    // Only a STILL-LIVE hold is worth confirming — an expired one has already
    // handed the slots back, so there is nothing left to lose and a "you will
    // lose your slots" prompt would be a lie.
    const holdIsLive = hold !== null && new Date(hold.expiresAt).getTime() > Date.now();
    if (holdIsLive) {
      setConfirmReleaseOpen(true);
      return;
    }
    void returnToTimeSlots();
  }, [hold, returnToTimeSlots]);

  const confirmReleaseAndBack = useCallback(async () => {
    setConfirmReleaseOpen(false);
    await returnToTimeSlots();
    toast.success("Your held slots were released — pick your times again.");
  }, [returnToTimeSlots]);

  const startOver = () => {
    releaseHold(hold);
    clearDraft();
    clearConfirmation();
    setResumedNotice(null);
    setHold(null);
    setSelectedSlots([]);
    setSlotGroups([]);
    setSelectedDate(null);
    setLivePaddleQty(0);
    setLiveBall(false);
    setDetails(null);
    setReviewedEmail(null);
    setPayment({ methodId: "gcash", proof: null });
    setIdempotencyKey(null);
    setResult(null);
    setError(null);
    setStep("select");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const courtNames = useMemo(
    () => courtIds.map((id) => courts.find((c) => c.id === id)?.name ?? "Court"),
    [courtIds, courts],
  );

  const currentStepIndex = STEPS_LOCAL.findIndex((s) => s.id === step);

  // Summary data — always live, no waiting for step transitions
  const summaryData: SummaryData = useMemo(
    () => ({
      selectedDate,
      selectedSlots,
      courtNames,
      slotGroups,
      rates,
      paddleQty: livePaddleQty,
      ball: liveBall,
      isHeld: !!hold,
      holdDeadlineMs: hold?.deadlineMs ?? null,
      canClearSlots: step === "select" && selectedSlots.length > 0,
    }),
    [selectedDate, selectedSlots, courtNames, slotGroups, rates, livePaddleQty, liveBall, hold, step],
  );

  const reviewInvoice = useMemo(() => {
    const groups = (slotGroups ?? []).filter((group) => group.slotStarts.length > 0);
    const courtLines = groups.length > 0
      ? groups.map((group) => {
          const slotStarts = [...group.slotStarts].sort();
          const rateRuns: { amount: number; slots: string[] }[] = [];
          for (const iso of slotStarts) {
            const amount = courtRateForSlot(rates, group.courtId, new Date(iso))?.amount ?? rates.morning;
            const previousRun = rateRuns[rateRuns.length - 1];
            const previousSlot = previousRun?.slots[previousRun.slots.length - 1];
            if (
              previousRun?.amount === amount &&
              previousSlot &&
              new Date(iso).getTime() - new Date(previousSlot).getTime() === 3_600_000
            ) {
              previousRun.slots.push(iso);
            } else {
              rateRuns.push({ amount, slots: [iso] });
            }
          }
          const amount = rateRuns.reduce((sum, run) => sum + run.amount * run.slots.length, 0);
          return {
            label: group.courtName,
            detail: rateRuns
              .map((run) => `${formatSlotRangesWithDates(run.slots)} · ${peso(run.amount)}/hour`)
              .join("; "),
            quantity: `${slotStarts.length} hour${slotStarts.length === 1 ? "" : "s"}`,
            amount,
          };
        })
      : selectedSlots.length > 0
        ? [{
            label: courtNames.join(", ") || "Court booking",
            detail: `${formatSlotRangesWithDates(selectedSlots)} · ${peso(rates.morning)}/hour${courtNames.length > 1 ? " per court" : ""}`,
            quantity: `${selectedSlots.length * Math.max(courtNames.length, 1)} court-hours`,
            amount: selectedSlots.length * Math.max(courtNames.length, 1) * rates.morning,
          }]
        : [];
    const courtTotal = courtLines.reduce((sum, line) => sum + line.amount, 0);
    // Rentals bill per booked court-hour (same basis as the server, which
    // prices one line per held court-slot pair) — a second court doubles them.
    const courtHours = groups.length > 0
      ? groups.reduce((sum, group) => sum + group.slotStarts.length, 0)
      : selectedSlots.length * Math.max(courtNames.length, 1);
    const paddleTotal = livePaddleQty > 0
      ? calculatePaddleRentalTotal(rates.paddle, livePaddleQty, courtHours)
      : 0;
    const ballTotal = liveBall ? rates.ball : 0;
    return {
      courtLines,
      courtTotal,
      paddleTotal,
      ballTotal,
      courtHours,
      total: courtTotal + paddleTotal + ballTotal,
    };
  }, [slotGroups, selectedSlots, courtNames, rates, livePaddleQty, liveBall]);

  const showSummaryPanel = step !== "confirmation";
  // Summary exists once there's a date, courts or slots to talk about. Both
  // summary surfaces check the same things; this keeps the desktop grid in step.
  const hasSummaryContent =
    !!selectedDate || selectedSlots.length > 0 || courtNames.length > 0;

  // Mobile sheet Continue — clicks the step's own CTA by id, so the real
  // hold/validation/submit path (including disabled states) always runs.
  const summaryAdvance: SummaryAdvance | null =
    step === "select"
      ? {
          targetId: "step1-advance",
          label: hold ? "Continue to Details" : "Continue",
          disabled: selectedSlots.length === 0,
        }
      : step === "details"
        ? { targetId: "details-advance", label: "Review Booking", disabled: false }
        : step === "review"
          ? { targetId: "review-advance", label: "Continue to Payment", disabled: !canContinueToPayment }
          : step === "payment"
          ? { targetId: "payment-advance", label: "Submit Booking", disabled: false }
          : null;

  if (!ready) {
    return <div className="min-h-[360px]" aria-busy="true" aria-label="Restoring booking" />;
  }

  return (
    <div className="space-y-6">
      {/* Stepper Navigation Indicator */}
      <nav aria-label="Booking flow progress" className="px-4 py-5">
        <div className="flex items-start justify-between">
          {STEPS_LOCAL.map((s, idx) => {
            const isCurrent = s.id === step;
            const isCompleted = idx < currentStepIndex || step === "confirmation";
            const StepIcon = s.icon;
            const isLast = idx === STEPS_LOCAL.length - 1;

            return (
              <button
                type="button"
                disabled
                key={s.id}
                aria-current={isCurrent ? "step" : undefined}
                className="relative flex flex-1 cursor-not-allowed flex-col items-center select-none disabled:opacity-100"
              >
                {/* Connector line */}
                {!isLast && (
                  <div
                    className={cn(
                      "absolute top-5 left-1/2 h-0.5 w-full -translate-y-1/2 transition-colors",
                      isCompleted ? "bg-pine" : "bg-line-warm/60",
                    )}
                    aria-hidden="true"
                  />
                )}
                {/* Circle */}
                <div
                  className={cn(
                    "relative z-10 flex size-10 items-center justify-center rounded-full border-2 transition-all",
                    isCurrent
                      ? "border-flame bg-flame text-white shadow-md"
                      : isCompleted
                        ? "border-pine bg-pine text-white"
                        : "border-line-warm/60 bg-cream text-warm-muted",
                  )}
                >
                  {isCompleted && !isCurrent ? (
                    <Check className="size-4" strokeWidth={3} />
                  ) : (
                    <StepIcon className="size-4" />
                  )}
                </div>
                {/* Label */}
                <span
                  className={cn(
                    "mt-2 text-center text-[11px] font-bold leading-tight",
                    isCurrent ? "text-flame" : isCompleted ? "text-pine" : "text-warm-muted",
                  )}
                >
                  {s.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Active Hold Banner for Review (after a Back from payment) and Payment */}
      {hold && (step === "review" || step === "payment") && (
        <HoldTimerBar deadlineMs={hold.deadlineMs} onExpired={handleHoldExpired} />
      )}

      {resumedNotice && !error && (
        <p
          role="status"
          className="rounded-2xl border border-pine/30 bg-oat/60 px-4 py-3 text-xs sm:text-sm font-semibold text-pine"
        >
          {resumedNotice}
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-2xl border border-error/40 bg-error/10 px-4 py-3 text-xs sm:text-sm font-semibold text-error"
        >
          {error}
        </p>
      )}

      {/* Two-column layout for steps 1–3 */}
      {showSummaryPanel ? (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-8">
          {/* Main content — 8 cols beside the summary, full width without it */}
          <div className={cn("lg:col-span-8", (!hasSummaryContent || step === "review") && "lg:col-span-12")}>
            {/* Step 1: Book (Courts → Date → Time → Equipment) */}
            {step === "select" && (
              <Step1DateTime
                initialCourts={courts}
                initialRates={rates}
                initialSelectedDate={selectedDate}
                initialCourtIds={courtIds}
                initialSelectedSlots={selectedSlots}
                initialPaddleQty={livePaddleQty}
                initialBall={liveBall}
                onContinue={handleContinueToDetails}
                onCancel={startOver}
                onClearSelection={handleClearSelection}
                onLiveUpdate={handleLiveUpdate}
              />
            )}

            {/* Step 2: Player Details (equipment pre-filled from step 1).
                No hold yet — slots are only reserved in step 4. */}
            {step === "details" && (
              <div className="animate-rise">
                <DetailsForm
                  maxHours={selectedSlots.length}
                  focusEmail={focusEmail}
                  defaultValues={
                    details ?? {
                      fullName: "",
                      email: "",
                      phone: "",
                      paddleQty: livePaddleQty,
                      paddleHours: null,
                      ball: liveBall,
                    }
                  }
                  busy={false}
                  onBack={() => { setFocusEmail(false); handleBackToSlots(); }}
                  onSubmit={(vals) => {
                    setFocusEmail(false);
                    if (vals.email !== details?.email) setReviewedEmail(null);
                    setDetails(vals);
                    // Keep live equipment in sync with any edits made in step 2
                    setLivePaddleQty(vals.paddleQty);
                    setLiveBall(vals.ball);
                    setStep("review");
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                />
              </div>
            )}

            {/* Confirmation before surrendering a live hold. Rendering it once
                here (not inside the details block) keeps it mounted across the
                step change that the confirm itself triggers. */}
            <Dialog open={confirmReleaseOpen} onOpenChange={setConfirmReleaseOpen}>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>Release your held slots?</DialogTitle>
                  <DialogDescription>
                    Going back to the slots page cancels the reservation on these times.
                    They become available to other customers straight away, and if someone
                    else books them first you will not be able to pick them again.
                  </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <button
                    type="button"
                    onClick={() => setConfirmReleaseOpen(false)}
                    className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line-warm/70 bg-white px-4 text-sm font-bold text-pine transition-colors hover:bg-cream"
                  >
                    Keep my slots
                  </button>
                  <button
                    type="button"
                    onClick={() => { void confirmReleaseAndBack(); }}
                    className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-flame px-4 text-sm font-bold text-white shadow-md transition-colors hover:bg-flame-hover"
                  >
                    <ArrowLeft className="size-4" />
                    Release and go back
                  </button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            {/* Step 3: Review — these slots are NOT held yet. The hold starts
                only when the customer continues to payment. */}
            {step === "review" && details && (
              <section className="animate-rise mx-auto w-full max-w-3xl" aria-labelledby="booking-review-title">
                <div className="rounded-2xl border border-line-warm/70 bg-white p-5 sm:p-8">
                  <h2 id="booking-review-title" className="text-2xl font-bold text-ink">Review booking</h2>
                  <p className="mt-1 text-sm text-warm-muted">Check your email and invoice before continuing to payment.</p>
                  {!hold && (
                    <p
                      role="status"
                      className="mt-3 rounded-2xl border border-flame/40 bg-flame-light/30 px-4 py-3 text-xs sm:text-sm font-semibold text-flame"
                    >
                      Your slot is not reserved yet. Continue to payment to hold it for 10 minutes. If you already paid, do not pay again; use your existing receipt.
                    </p>
                  )}

                <div className="mt-5 rounded-xl border border-line-warm bg-cream/30 px-4 py-3">
                  <h3 className="text-sm font-bold text-ink">Email for your QR pass</h3>
                  <div className="flex items-center justify-between gap-3">
                    <p className="min-w-0 break-all text-base font-semibold text-ink">{details.email || "Email required"}</p>
                    <button type="button" disabled={holdingForPayment} onClick={() => { setFocusEmail(true); setStep("details"); }} className="min-h-11 shrink-0 text-sm font-semibold text-pine underline underline-offset-4 hover:text-flame disabled:opacity-50">{details.email ? "Edit email" : "Add email"}</button>
                  </div>
                  {details.email ? (
                    <>
                      <p className="text-sm text-warm-muted">Double-check the spelling and any numbers before the @.</p>
                      <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 py-2 text-sm font-medium text-ink">
                        <input type="checkbox" className="size-4 shrink-0 accent-pine" checked={reviewedEmail === details.email} disabled={holdingForPayment} onChange={(event) => setReviewedEmail(event.currentTarget.checked ? details.email : null)} />
                        <span>I&apos;ve checked that this is my email address.</span>
                      </label>
                    </>
                  ) : (
                    <p className="text-sm text-warm-muted">Add your email before continuing to payment.</p>
                  )}
                </div>

                <div className="mt-5 border-y border-line-warm py-5">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-warm-muted">Booking</h3>
                  <dl className="mt-3 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
                    <div><dt className="text-warm-muted">Date</dt><dd className="font-medium text-ink">{formatSummaryDateRange(selectedDate, selectedSlots)}</dd></div>
                    <div><dt className="text-warm-muted">Court{courtNames.length === 1 ? "" : "s"}</dt><dd className="font-medium text-ink">{courtNames.join(", ") || "—"}</dd></div>
                  </dl>
                </div>

                <div className="py-5">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-warm-muted">Invoice</h3>
                  <div className="mt-3 divide-y divide-line-warm/70 border-y border-line-warm/70 text-sm">
                    {reviewInvoice.courtLines.map((line, index) => (
                      <div key={`${line.label}-${index}`} className="flex items-start justify-between gap-4 py-3">
                        <div className="min-w-0">
                          <p className="font-medium text-ink">{line.label} · {line.quantity}</p>
                          <p className="mt-0.5 text-xs leading-5 text-warm-muted">{line.detail}</p>
                        </div>
                        <span className="shrink-0 font-medium tabular-nums text-ink">{peso(line.amount)}</span>
                      </div>
                    ))}
                    {livePaddleQty > 0 && (
                      <div className="flex justify-between gap-4 py-3">
                        <span className="text-ink">Paddle rental · {livePaddleQty} × {reviewInvoice.courtHours} hour{reviewInvoice.courtHours === 1 ? "" : "s"}<span className="mt-0.5 block text-xs text-warm-muted">{peso(rates.paddle)} per paddle per hour</span></span>
                        <span className="shrink-0 font-medium tabular-nums text-ink">{peso(reviewInvoice.paddleTotal)}</span>
                      </div>
                    )}
                    {liveBall && (
                      <div className="flex justify-between gap-4 py-3">
                        <span className="text-ink">Ball set · one booking</span>
                        <span className="shrink-0 font-medium tabular-nums text-ink">{peso(reviewInvoice.ballTotal)}</span>
                      </div>
                    )}
                    <div className="flex justify-between gap-4 py-3 font-bold text-ink">
                      <span>Total due</span>
                      <span className="shrink-0 tabular-nums">{peso(reviewInvoice.total)}</span>
                    </div>
                  </div>
                </div>

                <div className="border-t border-line-warm py-5">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-warm-muted">Customer</h3>
                  <dl className="mt-3 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
                    <div><dt className="text-warm-muted">Name</dt><dd className="font-medium text-ink"><CustomerName name={details.fullName} /></dd></div>
                    <div><dt className="text-warm-muted">Phone</dt><dd className="font-medium text-ink">{details.phone}</dd></div>
                  </dl>
                </div>

                <div className="mt-3 flex items-center justify-between gap-4 border-t border-line-warm pt-5">
                  <button type="button" disabled={holdingForPayment} onClick={() => { setStep("details"); window.scrollTo({ top: 0, behavior: "smooth" }); }} className="min-h-11 px-1 text-sm font-semibold text-pine underline underline-offset-4 hover:text-flame disabled:opacity-50">Edit details</button>
                  <button type="button" id="review-advance" onClick={() => { void handleContinueToPayment(); }} disabled={!canContinueToPayment} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-flame px-5 text-sm font-semibold text-white hover:bg-flame-hover disabled:pointer-events-none disabled:opacity-50">
                    {holdingForPayment ? (
                      <><span>Holding your slots…</span><Timer className="size-4 animate-pulse" /></>
                    ) : (
                      <><span>Continue to Payment</span><CreditCard className="size-4" /></>
                    )}
                  </button>
                </div>
                </div>
              </section>
            )}

            {/* Step 3: Payment & Proof Upload */}
            {step === "payment" && hold && details && idempotencyKey && (
              <div className="animate-rise">
                <PaymentStep
                  holdTokens={hold.tokens}
                  ownerToken={hold.ownerToken ?? ownerToken}
                  summary={{
                    courtNames,
                    slotStarts: selectedSlots,
                    idempotencyKey,
                    holdDeadlineMs: hold.deadlineMs,
                    reclaimableUntilMs:
                      new Date(hold.expiresAt).getTime() + HOLD_GRACE_MINUTES * 60_000,
                  }}
                  details={details}
                  payment={payment}
                  onPaymentChange={setPayment}
                  onReselect={() => {
                    setHold(null);
                    setSelectedSlots([]);
                    setSlotGroups([]);
                    setError("Your slots are no longer available. Choose available times again. Your details and uploaded receipt are saved; a payment alone is not a booking confirmation.");
                    setStep("select");
                  }}
                  busy={submitting}
                  setBusy={setSubmitting}
                  onBack={() => {
                    setStep("review");
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  onHoldExpired={handleHoldExpired}
                  onHoldReclaimed={handleHoldReclaimed}
                  onSuccess={(res) => {
                    const confirmation = {
                      trackingToken: res.trackingToken,
                      trackingCode: res.trackingCode,
                      total: String(res.total),
                      emailDeferred: res.emailDeferred,
                      courtNames,
                      slotStarts: selectedSlots,
                      slotGroups,
                      dateStr: selectedDate,
                      details,
                    };
                    saveConfirmation(confirmation);
                    setResult(confirmation);
                    setHold(null);
                    setStep("confirmation");
                    clearDraft();
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                />
              </div>
            )}
          </div>

          {/* Sticky summary panel — desktop only. When it has nothing to show
              (fresh visit, or a Back just cleared the attempt) the main column
              takes the full width instead of leaving an empty 4-col gutter. */}
          {hasSummaryContent && step !== "review" ? (
            <div className="hidden lg:col-span-4 lg:block lg:sticky lg:top-24 lg:self-start">
              <BookingSummaryDesktop data={summaryData} />
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Mobile floating summary — steps 1–3 */}
      {showSummaryPanel && step !== "review" && <BookingSummaryMobile data={summaryData} advance={summaryAdvance} />}

      {/* Step 4: Confirmation */}
      {step === "confirmation" && result && (
        <ConfirmationStep {...result} rates={rates} onBookAnother={startOver} />
      )}

    </div>
  );
}
