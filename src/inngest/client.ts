import { eventType, Inngest } from "inngest";
import { z } from "zod";

/**
 * Inngest runs ByteWollf's background jobs (Phase 9).
 *
 * How it works: our app sends an *event* ("this bank connection needs a
 * sync"). Inngest stores it and calls our `/api/inngest` endpoint to run
 * the matching function, retrying it if it fails. Cron schedules work
 * the same way: Inngest calls us on time, even when nobody has the app
 * open.
 *
 * Locally, the Inngest Dev Server plays Inngest's part (INNGEST_DEV=1).
 * In production, INNGEST_EVENT_KEY lets us send events and
 * INNGEST_SIGNING_KEY proves to our endpoint that a call really came
 * from Inngest. The SDK reads all three from the environment itself.
 */
export const inngest = new Inngest({ id: "bytewollf" });

/**
 * "Bring this bank connection up to date." Sent by the schedule and by
 * Plaid webhooks. Only our server sends it, and it carries our own
 * PlaidItem id — never an access token.
 */
export const itemSyncRequested = eventType("plaid/item.sync-requested", {
  schema: z.object({
    itemId: z.string().min(1),
    reason: z.enum(["schedule", "webhook"]),
    /** Sync even if the connection synced in the last minute (new data is waiting). */
    force: z.boolean(),
  }),
});
