import { test } from "node:test";
import assert from "node:assert/strict";
import { customerAvatar, CUSTOMER_AVATAR_COLORS } from "../src/lib/customer-avatar";

test("customer avatars use first and last initials and stable normalized colors", () => {
  assert.equal(customerAvatar("Maria Clara Santos").initials, "MS");
  assert.equal(customerAvatar("Prince").initials, "P");
  assert.equal(customerAvatar("  ").initials, "");
  assert.equal(customerAvatar(null).initials, "");
  assert.equal(customerAvatar(undefined).initials, "");
  assert.equal(customerAvatar("Élodie 王").initials, "É王");
  assert.deepEqual(customerAvatar("  MARIA\tClara  SANTOS "), customerAvatar("Maria Clara Santos"));
  assert.deepEqual(customerAvatar("E\u0301lodie 王"), customerAvatar("Élodie 王"));
  const colors = new Set(["Maria", "John", "Ana", "Ben", "Carlos", "Dina"].map(name => customerAvatar(name).background));
  assert.ok(colors.size > 1);
});

test("every avatar color pair meets small-text contrast of 4.5:1", () => {
  const luminance = (hex: string) => {
    const rgb = hex.slice(1).match(/../g)!.map(channel => {
      const value = parseInt(channel, 16) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  };
  for (const { background, foreground } of CUSTOMER_AVATAR_COLORS) {
    const ratio = (luminance(background) + 0.05) / (luminance(foreground) + 0.05);
    assert.ok(ratio >= 4.5, `${background}/${foreground}: ${ratio}`);
  }
});
