import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth";

/**
 * Catch-all route that exposes Better Auth's HTTP endpoints, e.g.
 *   POST /api/auth/sign-in/email
 *   POST /api/auth/sign-up/email   (disabled: personal app, D25)
 *   POST /api/auth/sign-out
 *   GET  /api/auth/get-session
 * The browser auth client (`src/lib/auth-client.ts`) calls these.
 */
export const { GET, POST } = toNextJsHandler(auth);
