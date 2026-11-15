import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const route = await readFile(new URL("../src/app/api/submit/route.ts", import.meta.url), "utf8");

test("submit keeps uploaded receipts available after retryable or terminal preflight failures", () => {
  assert.match(route, /verifyProofFile\(body\.proof\)/);
  assert.doesNotMatch(route, /discardProofObject/);
});

test("submit does not bypass hold, proof or slot validation using an idempotency key", () => {
  const proofCheck = route.indexOf("verifyProofFile(body.proof)");
  const holdCheck = route.indexOf('.from("holds")');
  const clashCheck = route.indexOf("matchingClashRows.length > 0");
  const rpcCall = route.indexOf('db.rpc("rpc_submit_booking"');
  assert.ok(proofCheck >= 0 && proofCheck < rpcCall);
  assert.ok(holdCheck >= 0 && holdCheck < rpcCall);
  assert.ok(clashCheck >= 0 && clashCheck < rpcCall);
});
