import { track } from "@vercel/analytics";
import type { DemoSignerScheme } from "./adapter";

/**
 * Custom events for /demo (Vercel Web Analytics), to see whether visitors
 * pick the post-quantum account and get through the journey with it.
 *
 * Only coarse, anonymous properties: which kind of account, live or
 * simulated, and an outcome or error code. Never an address, key, amount,
 * recipient or transaction hash.
 */
export type DemoEvent =
  | { name: "Demo Account Created"; scheme: DemoSignerScheme }
  | { name: "Demo Account Failed"; scheme: DemoSignerScheme; code: string }
  | { name: "Demo Limit Set"; scheme: DemoSignerScheme }
  | { name: "Demo Send"; scheme: DemoSignerScheme; status: "success" | "pending" }
  | { name: "Demo Send Blocked"; scheme: DemoSignerScheme }
  | { name: "Demo PQ Explainer Opened" };

export function trackDemo(event: DemoEvent, mode: "live" | "simulated", send: typeof track = track): void {
  const { name, ...properties } = event;
  try {
    send(name, { ...properties, mode });
  } catch {
    /* Analytics must never break the demo. */
  }
}
