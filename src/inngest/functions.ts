import { NonRetriableError } from "inngest";
import { inngest, itemSyncRequested } from "@/inngest/client";
import { itemsDueForSync, NeedsUserActionError, syncItemInBackground } from "@/lib/plaid/background";

/**
 * ByteWollf's background jobs. Both are served by /api/inngest.
 *
 * 1. scheduledSync (every 6 hours): finds every healthy bank connection
 *    and queues one sync event per connection ("fan-out"). Each connection
 *    then syncs on its own, so one slow or broken bank can't hold up the rest.
 *
 * 2. syncItem: syncs one connection. It runs for scheduled syncs and for
 *    Plaid webhooks ("new transactions are ready").
 */

/** Every 6 hours, at minute 17 (UTC) to avoid the top-of-the-hour rush. */
export const SYNC_SCHEDULE = "TZ=UTC 17 */6 * * *";

export const scheduledSync = inngest.createFunction(
  {
    id: "scheduled-bank-sync",
    name: "Scheduled bank sync",
    triggers: [{ cron: SYNC_SCHEDULE }],
  },
  async ({ step }) => {
    // Each step's result is saved by Inngest, so a retry doesn't redo finished steps.
    const itemIds = await step.run("find-connections", () => itemsDueForSync());
    if (itemIds.length === 0) return { queued: 0 };

    await step.sendEvent(
      "queue-syncs",
      itemIds.map((itemId) => itemSyncRequested.create({ itemId, reason: "schedule", force: false })),
    );
    return { queued: itemIds.length };
  },
);

export const syncItem = inngest.createFunction(
  {
    id: "sync-bank-connection",
    name: "Sync a bank connection",
    triggers: [itemSyncRequested],
    // Never sync the same connection twice at once (its transaction cursor
    // must move forward one step at a time). Different banks run in parallel.
    concurrency: { limit: 1, key: "event.data.itemId" },
    // Plaid often sends several webhooks in a row (e.g. "first 30 days
    // ready", then "full history ready"). Wait for a quiet 15 seconds and
    // sync once.
    debounce: { key: "event.data.itemId", period: "15s" },
    retries: 4, // temporary problems (bank down, rate limit) back off and retry
  },
  async ({ event, step }) => {
    return step.run("sync", async () => {
      try {
        return await syncItemInBackground(event.data.itemId, { force: event.data.force });
      } catch (error) {
        // Expired login etc.: the Accounts page already shows "Reconnect". Don't retry.
        if (error instanceof NeedsUserActionError) throw new NonRetriableError(error.message);
        throw error;
      }
    });
  },
);

export const functions = [scheduledSync, syncItem];
