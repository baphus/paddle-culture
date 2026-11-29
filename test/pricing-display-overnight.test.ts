import { test } from "node:test";
import assert from "node:assert/strict";
import { courtRateForSlot, FALLBACK_RATES, type CourtHourRate } from "../src/lib/pricing-display";

const overnight: CourtHourRate = { courtId: "c1", dayOfWeek: 1, openTime: "18:00", closeTime: "03:00", amount: 300 };
const at = (iso: string, courtRates = [overnight]) => courtRateForSlot({ ...FALLBACK_RATES, courtRates }, "c1", new Date(iso));

test("display rates carry previous weekday's overnight price through closing", () => {
  assert.equal(at("2026-11-30T16:00:00Z")?.amount, 300);
  assert.equal(at("2026-11-30T18:00:00Z")?.amount, 300);
  assert.equal(at("2026-11-30T19:00:00Z"), null);
  assert.equal(at("2026-11-29T17:00:00Z"), null);
});

test("current weekday rate wins over previous overnight rate, without leaking today's evening rate into morning", () => {
  const tuesday: CourtHourRate = { ...overnight, dayOfWeek: 2, openTime: "00:00", closeTime: "03:00", amount: 450 };
  assert.equal(at("2026-11-30T16:00:00Z", [overnight, tuesday])?.amount, 450);
  assert.equal(at("2026-11-30T16:00:00Z", [{ ...overnight, dayOfWeek: 2, amount: 500 }, overnight])?.amount, 300);
});

test("Sunday overnight wraps into Monday and equal endpoints match server's day ownership", () => {
  assert.equal(at("2026-11-29T16:00:00Z", [{ ...overnight, dayOfWeek: 0 }])?.amount, 300);
  const fullDay = { ...overnight, openTime: "07:00", closeTime: "07:00" };
  assert.equal(at("2026-11-29T22:00:00Z", [fullDay]), null);
  assert.equal(at("2026-11-30T22:00:00Z", [fullDay])?.amount, 300);
});
