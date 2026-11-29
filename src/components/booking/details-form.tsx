"use client";

import { useMemo } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  ArrowLeft,
  ArrowRight,
  CircleAlert,
  Mail,
  Phone,
  User,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { isValidPhMobile, normalizePhone } from "@/lib/booking/phone";
import { LoadingAnimation } from "@/components/ui/loading-animation";
import { suggestEmailDomain } from "@/lib/booking/email";

export interface DetailsValues {
  fullName: string;
  email: string;
  phone: string;
  paddleQty: number;
  paddleHours: number | null; // always null — duration equals booked court hours
  ball: boolean;
}

function makeDetailsSchema(_maxHours?: number) {
  return z.object({
    fullName: z.string().trim().min(1, "Enter your full name.").max(100),
    email: z.string().trim().email("Enter a valid email address.").max(254),
    phone: z
      .string()
      .trim()
      .min(1, "Enter a contact number.")
      .max(30)
      .transform(normalizePhone)
      .refine(isValidPhMobile, "Enter a valid PH mobile number (e.g. 0917 123 4567)."),
  });
}

type DetailsFormFields = Pick<DetailsValues, "fullName" | "email" | "phone">;

export default function DetailsForm({
  maxHours,
  defaultValues,
  focusEmail,
  busy,
  onBack,
  onSubmit,
}: {
  maxHours?: number;
  defaultValues?: Partial<DetailsValues>;
  focusEmail?: boolean;
  busy: boolean;
  onBack: () => void;
  onSubmit: (values: DetailsValues) => void;
}) {
  const schema = useMemo(() => makeDetailsSchema(maxHours), [maxHours]);

  const form = useForm<DetailsFormFields>({
    resolver: zodResolver(schema) as unknown as Resolver<DetailsFormFields>,
    defaultValues: {
      fullName: defaultValues?.fullName ?? "",
      email: defaultValues?.email ?? "",
      phone: defaultValues?.phone ?? "",
    },
  });

  const emailValue = form.watch("email");
  const emailSuggestion = useMemo(
    () => suggestEmailDomain(emailValue ?? ""),
    [emailValue],
  );

  return (
    <form
      onSubmit={form.handleSubmit((v) =>
        onSubmit({
          fullName: v.fullName,
          email: v.email,
          phone: v.phone,
          paddleQty: defaultValues?.paddleQty ?? 0,
          paddleHours: null, // duration equals booked court hours; set server-side
          ball: defaultValues?.ball ?? false,
        }),
      )}
      className="space-y-6"
    >
      {/* Player Information Card */}
      <div className="rounded-3xl border border-line-warm/70 bg-white p-6 shadow-sm sm:p-8">
        <div className="mb-6 flex items-center justify-between border-b border-line-warm/40 pb-4">
          <div>
            <h2 className="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
              Player Information
            </h2>
            <p className="mt-1 text-xs text-warm-muted sm:text-sm">
              We’ll use your email to send booking updates and your QR pass.
            </p>
          </div>
          <div className="hidden size-10 items-center justify-center rounded-2xl bg-oat text-pine sm:flex">
            <User className="size-5" />
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          {/* Full Name */}
          <div className="space-y-2">
            <label htmlFor="fullName" className="flex items-center gap-1.5 text-xs font-bold text-pine">
              <User className="size-3.5 text-flame" />
              <span>Full Name</span>
              <span className="text-error">*</span>
            </label>
            <input
              id="fullName"
              autoComplete="name"
              placeholder="e.g. Juan dela Cruz"
              {...form.register("fullName")}
              className={cn(
                "h-12 w-full rounded-xl border bg-cream/30 px-4 text-sm font-medium text-ink transition-all placeholder:text-warm-muted/60 focus:bg-white focus:outline-none",
                form.formState.errors.fullName
                  ? "border-error focus:border-error focus:ring-1 focus:ring-error"
                  : "border-line-warm focus:border-flame focus:ring-2 focus:ring-flame/15",
              )}
            />
            {form.formState.errors.fullName && (
              <p role="alert" className="flex items-center gap-1 text-xs font-semibold text-error">
                <CircleAlert className="size-3.5" />
                <span>{form.formState.errors.fullName.message}</span>
              </p>
            )}
          </div>

          {/* Contact Number */}
          <div className="space-y-2">
            <label htmlFor="phone" className="flex items-center gap-1.5 text-xs font-bold text-pine">
              <Phone className="size-3.5 text-flame" />
              <span>Contact Number</span>
              <span className="text-error">*</span>
            </label>
            <input
              id="phone"
              autoComplete="tel"
              placeholder="e.g. 09123456789"
              {...form.register("phone")}
              className={cn(
                "h-12 w-full rounded-xl border bg-cream/30 px-4 text-sm font-medium text-ink transition-all placeholder:text-warm-muted/60 focus:bg-white focus:outline-none",
                form.formState.errors.phone
                  ? "border-error focus:border-error focus:ring-1 focus:ring-error"
                  : "border-line-warm focus:border-flame focus:ring-2 focus:ring-flame/15",
              )}
            />
            {form.formState.errors.phone && (
              <p role="alert" className="flex items-center gap-1 text-xs font-semibold text-error">
                <CircleAlert className="size-3.5" />
                <span>{form.formState.errors.phone.message}</span>
              </p>
            )}
          </div>

          {/* Email Address */}
          <div className="space-y-2 sm:col-span-2">
            <label htmlFor="email" className="flex items-center gap-1.5 text-xs font-bold text-pine">
              <Mail className="size-3.5 text-flame" />
              <span>Email address</span>
              <span className="text-error" aria-hidden="true">*</span>
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              autoFocus={focusEmail}
              aria-invalid={!!form.formState.errors.email}
              required
              aria-describedby={form.formState.errors.email ? "booking-email-error" : "booking-email-hint"}
              autoCorrect="off"
              spellCheck={false}
              placeholder="juan@example.com"
              {...form.register("email")}
              className={cn(
                "h-12 w-full rounded-xl border bg-cream/30 px-4 text-sm font-medium text-ink transition-all placeholder:text-warm-muted/60 focus:bg-white focus:outline-none",
                form.formState.errors.email
                  ? "border-error focus:border-error focus:ring-1 focus:ring-error"
                  : "border-line-warm focus:border-flame focus:ring-2 focus:ring-flame/15",
              )}
            />
            <p id="booking-email-hint" className="text-xs text-warm-muted">
Double-check the spelling and numbers so your booking email goes to the right inbox.
            </p>
            {form.formState.errors.email ? (
              <p id="booking-email-error" role="alert" className="flex items-center gap-1 text-xs font-semibold text-error">
                <CircleAlert className="size-3.5" />
                <span>{form.formState.errors.email.message}</span>
              </p>
            ) : emailSuggestion && (
              <div
                role="status"
                className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800"
              >
                <span>
                  Did you mean{" "}
                  <strong className="font-semibold">{emailSuggestion.correctedEmail}</strong>?
                </span>
                <button
                  type="button"
                  onClick={() =>
                    form.setValue("email", emailSuggestion.correctedEmail, {
                      shouldValidate: true,
                      shouldDirty: true,
                    })
                  }
                  className="rounded-md bg-amber-200/70 px-2 py-0.5 font-bold text-amber-900 transition-colors hover:bg-amber-200"
                >
                  Fix it
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Buttons */}
      <div className="flex items-center justify-between gap-3 pt-2">
        <button
          type="button"
          onClick={onBack}
          disabled={busy}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-line-warm/70 bg-white px-5 text-sm font-bold text-pine transition-all hover:bg-cream active:scale-[0.99] disabled:opacity-50"
        >
          <ArrowLeft className="size-4" />
          <span>Back to Slots</span>
        </button>

        <button
          type="submit"
          id="details-advance"
          disabled={busy}
          className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-flame px-7 text-sm font-bold text-white shadow-md transition-all hover:bg-flame-hover active:scale-[0.99] disabled:opacity-50"
        >
            {busy ? (
              <><LoadingAnimation size="compact" label="Preparing payment" /> <span>Preparing payment…</span></>
            ) : (
              <><span>Review Booking</span><ArrowRight className="size-4" /></>
            )}
        </button>
      </div>
    </form>
  );
}
