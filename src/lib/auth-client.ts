import { createAuthClient } from "better-auth/react";

/**
 * Browser-side auth client. It only calls our own /api/auth endpoints;
 * it never sees secrets. The session cookie is HTTP-only, so JavaScript
 * in the page cannot read it either.
 */
export const authClient = createAuthClient();

export const { signIn, signUp, signOut } = authClient;
