import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";
import { withWorkflow } from "workflow/next";

// Generated meditation covers are public objects in Supabase Storage, shown
// through next/image so a 56px thumbnail is not served the 1024px original.
// Only the covers bucket is allowed, so the optimizer is no proxy for anything
// else. A local Supabase is on a loopback address, which Next refuses to
// fetch from unless told to; that is allowed only when the project URL is
// itself local, never for a deployed one.
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL)
  : null;
const supabaseIsLocal =
  !!supabaseUrl && ["127.0.0.1", "localhost", "[::1]"].includes(supabaseUrl.hostname);

// Sent on every response (ZEN-37, before signups open). No page is meant to
// be framed, so no other site can overlay a signed-in visitor's Library or a
// meditation's publish and delete controls (clickjacking): `frame-ancestors`
// for current browsers, X-Frame-Options for old ones. nosniff stops a browser
// guessing a script out of an uploaded file. Referrer-Policy keeps the path
// and query out of requests to other sites. Permissions-Policy turns off
// device APIs nothing here uses, and allows the microphone to this origin
// only, for speaking a request into the studio (ZEN-45). A full content security policy is later
// work: the inline install script, Sentry and Supabase all need allowing.
const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=()" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  images: {
    remotePatterns: supabaseUrl
      ? [
          {
            protocol: supabaseUrl.protocol === "http:" ? "http" : "https",
            hostname: supabaseUrl.hostname,
            port: supabaseUrl.port,
            pathname: "/storage/v1/object/public/meditation-covers/**",
            search: "",
          },
        ]
      : [],
    // A cover's path is random and never rewritten (a new cover is a new
    // object), so an optimized copy can be kept for a month.
    minimumCacheTTL: 31 * 24 * 60 * 60,
    dangerouslyAllowLocalIP: supabaseIsLocal,
  },
};

// Source maps upload to Sentry on builds that have SENTRY_AUTH_TOKEN (set in
// Vercel), then are deleted so they are never served. Without the token no
// source maps are generated at all, so a build can't publish them by accident.
export default withSentryConfig(withWorkflow(nextConfig), {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
  silent: !process.env.CI,
  telemetry: false,
});
