export const CUSTOMER_AVATAR_COLORS = [
  { background: "#ffdbce", foreground: "#7f2a00" },
  { background: "#caebc9", foreground: "#314d34" },
  { background: "#cfe5fc", foreground: "#34495b" },
  { background: "#ede0f5", foreground: "#593568" },
  { background: "#fce5bb", foreground: "#704b16" },
  { background: "#f6dce4", foreground: "#78334d" },
] as const;

export function customerAvatar(name: string | null | undefined) {
  const normalized = (name ?? "").normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase();
  const parts = normalized.split(" ").filter(Boolean);
  const firstLetter = (part: string) => Array.from(part)[0] ?? "";
  const initials = parts.length
    ? (firstLetter(parts[0]) + (parts.length > 1 ? firstLetter(parts[parts.length - 1]) : "")).toUpperCase()
    : "";
  let hash = 0;
  for (const character of normalized) hash = (Math.imul(hash, 31) + character.codePointAt(0)!) >>> 0;
  return { initials, ...CUSTOMER_AVATAR_COLORS[hash % CUSTOMER_AVATAR_COLORS.length] };
}
