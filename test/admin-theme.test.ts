import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync("src/app/globals.css", "utf8");
const light = css.slice(css.indexOf(":root {", css.indexOf("@theme inline")), css.indexOf("\n.dark {", css.indexOf("@theme inline")));
const token = (name: string) => {
  const value = light.match(new RegExp(`--admin-${name}: (#[0-9a-f]{6});`))?.[1];
  assert.ok(value, `Missing light admin token: ${name}`);
  return value;
};
function luminance(hex: string) {
  const rgb = hex.slice(1).match(/../g)!.map(value => {
    const channel = parseInt(value, 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
}
function contrast(a: string, b: string) {
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

test("admin light surfaces separate and text/control contrast stays readable", () => {
  assert.match(css, /:root:not\(\.dark\):has\(\[data-admin-shell\]\)/);
  assert.ok(luminance(token("card")) - luminance(token("background")) >= 0.15);
  const controls = css.slice(css.indexOf("/* Controls have their own surface"), css.indexOf("@layer base {", css.indexOf("/* Controls have their own surface")));
  for (const selector of ['input:not([type="hidden"])', "select,", "textarea,", '[data-variant="outline"]', '[data-variant="secondary"]', '[data-slot="view-toggle-thumb"]', "button.bg-background"]) {
    assert.ok(controls.includes(selector), `Missing control coverage: ${selector}`);
  }
  assert.match(controls, /background-color: var\(--admin-control\)/);
  assert.match(controls, /border-color: var\(--admin-input\)/);
  assert.ok(contrast(token("input"), "#ffffff") >= 3);
  assert.match(readFileSync("src/components/ui/button.tsx", "utf8"), /data-variant=\{variant\}/);
  for (const surface of ["background", "card", "popover", "muted", "accent"]) {
    assert.ok(contrast(token("foreground"), token(surface)) >= 4.5, surface);
    assert.ok(contrast(token("muted-foreground"), token(surface)) >= 4.5, `muted on ${surface}`);
    assert.ok(contrast(token("input"), token(surface)) >= 3, `input on ${surface}`);
  }
});
