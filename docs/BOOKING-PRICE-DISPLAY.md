# Booking layout and original-price display

Admin creation stays single-step. The court grid shows per-hour estimates; the right panel contains rate-split items, customer information, rentals, payment and Create booking. Existing authorization, required customer fields, holds, notifications, proof handling and server pricing remain unchanged.

## Apply before rollout

Run these existing files in the Supabase SQL editor, in order:

1. `supabase/rpc-functions.sql`
2. `supabase/refund.sql`
3. `supabase/security-lockdown.sql` (last, following the normal project setup order)

No new table, column, function signature or generated Drizzle migration is needed. Creation RPCs now retain the server-calculated pricing lines in their existing audit snapshots, including admin bookings without notifications. Decision/refund outbox payloads copy those original lines rather than calculating prices from current settings. Existing function authorization and pinned search paths remain unchanged.

These SQL changes are source changes only until explicitly applied. No live database changes were performed as part of implementation.

## Historical bookings

Saved-booking details and tracking invoices first read the creation audit snapshot, then fall back to an existing email-outbox snapshot. A snapshot must contain valid price lines adding up to the recorded booking total. Only pricing lines, not audit/outbox payloads or recipient metadata, reach the UI.

Bookings predating audit price snapshots can lose their item-price history when outbox retention deletes old rows. If neither original snapshot exists, show the recorded total and an explicit unavailable-item-prices message. Never reconstruct historical charges using current operating-hour rates. Existing queued or delivered emails are not rewritten.

## Manual acceptance

- Select adjacent hours with different rates: each rate has its own time range and subtotal; selected grid cells still show their prices.
- Select adjacent equal-rate hours, a gap, another court and hours crossing midnight: merge only adjacent equal-rate hours on the same court and Manila date.
- Check desktop independent panel scrolling and mobile stacking; ensure all fields and Create booking remain reachable.
- Create bookings with/without notification, rentals, cash and optional proof; verify original behavior.
- Change configured rates after creating a test booking: saved admin details, tracking invoice and newly generated decision/refund emails must retain original amounts.
- Check a legacy booking without snapshots: recorded total remains visible, with no invented per-item prices.

Browser, live database execution and actual email delivery need manual verification. Unit tests cover grouping, snapshot selection/validation and email rendering; SQL tests inspect source wiring, not database execution.
