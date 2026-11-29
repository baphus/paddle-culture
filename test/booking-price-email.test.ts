import { test } from "node:test";
import assert from "node:assert/strict";
import { renderOutboxEmail } from "../src/lib/mail/templates";

test("decision and refund emails preserve separate original rates with equivalent timestamp offsets", async () => {
  const slots = ["2026-11-30T16:00:00+08:00", "2026-11-30T17:00:00+08:00"].map(slotStart => ({ courtId: "c1", courtName: "Court 1", slotStart }));
  const lines = slots.map((slot, i) => ({ kind: "court", courtId: "c1", detail: `Court @ ${new Date(slot.slotStart).toISOString()}`, unitAmount: i ? "300.00" : "150.00", amount: i ? "300.00" : "150.00", qty: 1 }));
  for (const template of ["booking_customer_approved", "booking_customer_rejected", "booking_customer_refunded"]) {
    const email = await renderOutboxEmail(template, { fullName: "Test", total: "450.00", slots, lines });
    assert.match(email.text, /₱150.00\/hour/);
    assert.match(email.text, /₱300.00\/hour/);
    assert.match(email.html, /₱150.00\/hour/);
    assert.match(email.html, /₱300.00\/hour/);
  }
});
