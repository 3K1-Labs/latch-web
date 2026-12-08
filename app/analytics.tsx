"use client";

import { Analytics, type BeforeSendEvent } from "@vercel/analytics/next";

/** Paths whose page views are kept; /demo also sends its own custom events (lib/demo/analytics.ts). */
const TRACKED_PATHS = new Set(["/", "/demo"]);

export function filterHomepageEvent(event: BeforeSendEvent): BeforeSendEvent | null {
  const url = new URL(event.url);

  if (!TRACKED_PATHS.has(url.pathname)) return null;

  url.search = "";
  url.hash = "";
  return { ...event, url: url.toString() };
}

export function HomepageAnalytics() {
  return <Analytics beforeSend={filterHomepageEvent} />;
}
