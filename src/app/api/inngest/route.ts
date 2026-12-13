import { serve } from "inngest/next";
import { inngest } from "@/inngest/client";
import { functions } from "@/inngest/functions";

/**
 * The endpoint Inngest calls to run our background jobs.
 *
 * It's public on purpose (Inngest has to reach it), but in production the
 * SDK rejects any call that isn't signed with INNGEST_SIGNING_KEY, so no
 * one else can trigger a sync. Locally the Dev Server talks to it
 * (INNGEST_DEV=1).
 */
export const { GET, POST, PUT } = serve({ client: inngest, functions });

// A full first sync of a bank can take a while; give it time on Vercel.
export const maxDuration = 60;
