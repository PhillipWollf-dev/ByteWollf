import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

/**
 * Content Security Policy: the browser refuses to load scripts, frames or
 * connections from anywhere not listed here, which limits the damage of an
 * XSS bug (an injected script couldn't send data to an attacker's server).
 *
 * - Plaid Link is the only third party: its script and iframe come from
 *   cdn.plaid.com (https://plaid.com/docs/link/web/#content-security-policy).
 * - 'unsafe-inline' scripts are needed for Next.js's inline bootstrap
 *   without nonces (nonces would force every page to render per request).
 *   React escapes everything we render, so inline injection is unlikely;
 *   the other directives still block loading code from other hosts.
 * - 'unsafe-eval' only in development (React's dev tooling uses it).
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""} https://cdn.plaid.com`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self' data:",
  "connect-src 'self' https://cdn.plaid.com https://production.plaid.com https://sandbox.plaid.com",
  "frame-src https://cdn.plaid.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  // Never allow the app inside someone else's iframe (clickjacking).
  { key: "X-Frame-Options", value: "DENY" },
  // Don't let browsers guess content types (e.g. treat a JSON file as HTML).
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Other sites see only our origin, never full URLs (which may contain ids).
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // We need none of these browser features.
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  // Always use HTTPS for two years, including subdomains (ignored on http://localhost).
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]),
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Don't advertise the framework in an `X-Powered-By` header.
  poweredByHeader: false,
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
