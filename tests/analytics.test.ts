import { describe, expect, test } from "bun:test";
import { filterHomepageEvent } from "../app/analytics";
import { trackDemo } from "../lib/demo/analytics";

describe("homepage analytics", () => {
  test("retains homepage views", () => {
    const event = { type: "pageview" as const, url: "https://uselatch.app/" };

    expect(filterHomepageEvent(event)).toEqual(event);
  });

  test("removes query parameters and fragments without mutating the event", () => {
    const event = {
      type: "pageview" as const,
      url: "https://uselatch.app/?token=synthetic-test-value&utm_source=test#signup",
    };

    expect(filterHomepageEvent(event)).toEqual({
      type: "pageview",
      url: "https://uselatch.app/",
    });
    expect(event.url).toContain("synthetic-test-value");
  });

  test.each([
    "/waitlist/confirm?token=synthetic-test-value",
    "/waitlist/unsubscribe?token=synthetic-test-value",
    "/passkey-bridge",
    "/api/waitlist",
  ])("excludes %s", (path) => {
    expect(
      filterHomepageEvent({ type: "pageview", url: `https://uselatch.app${path}` }),
    ).toBeNull();
  });
});

describe("demo analytics", () => {
  test("keeps /demo page views and events, without query or fragment", () => {
    expect(filterHomepageEvent({ type: "event", url: "https://demo.uselatch.app/demo?simulated=1#fund" })).toEqual({
      type: "event",
      url: "https://demo.uselatch.app/demo",
    });
    expect(filterHomepageEvent({ type: "pageview", url: "https://uselatch.app/demo" })?.url).toBe("https://uselatch.app/demo");
    expect(filterHomepageEvent({ type: "event", url: "https://uselatch.app/demo/other" })).toBeNull();
  });

  test("events carry only the scheme, mode and outcome", () => {
    const sent: [string, unknown][] = [];
    trackDemo({ name: "Demo Account Created", scheme: "mldsa" }, "live", (name, properties) => void sent.push([name, properties]));
    trackDemo({ name: "Demo Account Failed", scheme: "passkey", code: "account_deploy_failed" }, "simulated", (name, properties) => void sent.push([name, properties]));
    expect(sent).toEqual([
      ["Demo Account Created", { scheme: "mldsa", mode: "live" }],
      ["Demo Account Failed", { scheme: "passkey", code: "account_deploy_failed", mode: "simulated" }],
    ]);
  });

  test("a failing tracker never breaks the demo", () => {
    expect(() =>
      trackDemo({ name: "Demo PQ Explainer Opened" }, "live", () => {
        throw new Error("blocked by an ad blocker");
      }),
    ).not.toThrow();
  });
});
