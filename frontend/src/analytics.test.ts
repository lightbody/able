import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ph = vi.hoisted(() => ({
  init: vi.fn(),
  register: vi.fn(),
  identify: vi.fn(),
  reset: vi.fn(),
  capture: vi.fn(),
}));
vi.mock("posthog-js", () => ({ default: ph }));

import { _resetForTests, initAnalytics, maskAttribute, setAnalyticsUser, track } from "./analytics";
import { SECRET_PATHS } from "./privacy";

// The app's own secret paths, put back after each test.
const registered = [...SECRET_PATHS];

// The app's own events change; these tests use one of their own.
const trackAny = track as unknown as (event: string, properties: Record<string, unknown>) => void;

function enable(env: Record<string, string> = {}) {
  vi.stubEnv("VITE_POSTHOG_KEY", "phc_test");
  vi.stubEnv("VITE_POSTHOG_HOST", "https://us.i.posthog.com");
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
}

beforeEach(() => {
  _resetForTests();
  vi.clearAllMocks();
});
afterEach(() => {
  vi.unstubAllEnvs();
  SECRET_PATHS.splice(0, SECRET_PATHS.length, ...registered);
});

describe("analytics", () => {
  it("sends nothing without a project key", async () => {
    vi.stubEnv("VITE_POSTHOG_KEY", "");
    vi.stubEnv("VITE_POSTHOG_HOST", "https://us.i.posthog.com");
    await initAnalytics();
    setAnalyticsUser("user_01ABC");
    trackAny("note_created", {});
    expect(ph.init).not.toHaveBeenCalled();
    expect(ph.identify).not.toHaveBeenCalled();
    expect(ph.capture).not.toHaveBeenCalled();
  });

  it("sends named events and pageviews only, and stores nothing on the device", async () => {
    enable();
    await initAnalytics();
    const [key, config] = ph.init.mock.calls[0];
    expect(key).toBe("phc_test");
    expect(config).toMatchObject({
      api_host: "https://us.i.posthog.com",
      persistence: "memory",
      capture_pageview: "history_change",
      autocapture: false,
      rageclick: false,
      capture_dead_clicks: false,
      enable_heatmaps: false,
      capture_exceptions: false,
      disable_surveys: true,
      advanced_disable_feature_flags: true,
    });
  });

  // With nothing stored, each page load has a new anonymous id: joining
  // them all to the person would pass PostHog's limit on ids.
  it("doesn't join each page load's anonymous id to the person", async () => {
    enable();
    await initAnalytics();
    expect(ph.init.mock.calls[0][1].reuseAnonymousId).toBe(true);
  });

  it("tags every event with the deploy's environment and version", async () => {
    enable({ VITE_DEPLOY_ENVIRONMENT: "myapp-pr7", VITE_APP_VERSION: "abc123" });
    await initAnalytics();
    expect(ph.register).toHaveBeenCalledWith({
      deployment_environment: "myapp-pr7",
      app_version: "abc123",
      $geoip_disable: true,
    });
  });

  it("keeps session replay off unless the app turned it on, and masks it all", async () => {
    enable();
    await initAnalytics();
    expect(ph.init.mock.calls[0][1].disable_session_recording).toBe(true);

    _resetForTests();
    vi.clearAllMocks();
    enable({ VITE_POSTHOG_SESSION_REPLAY: "on" });
    await initAnalytics();
    const config = ph.init.mock.calls[0][1];
    expect(config.disable_session_recording).toBe(false);
    expect(config.session_recording).toMatchObject({
      maskAllInputs: true,
      maskTextSelector: "*",
      maskAttributeFn: maskAttribute,
    });
    expect(config.session_recording).toMatchObject({
      recordHeaders: false,
      recordBody: false,
      captureCanvas: { recordCanvas: false },
    });
    expect(config.enable_recording_console_log).toBe(false);
  });

  it("sends no console logs, whatever the project's settings", async () => {
    enable();
    await initAnalytics();
    const { logs } = ph.init.mock.calls[0][1];
    expect(logs.captureConsoleLogs).toBe(false);
    expect(logs.beforeSend({ body: "GET /invite/s3cret" })).toBeNull();
  });

  it("masks every recorded attribute that isn't layout", () => {
    for (const name of ["aria-label", "title", "alt", "href", "src", "value", "placeholder", "data-name"]) {
      expect(maskAttribute(name, "Edit Sam's chore")).toBe("*");
    }
    expect(maskAttribute("href", "https://app.example/invite/s3cret", { tagName: "A" } as Element)).toBe("*");
    expect(maskAttribute("href", "/assets/main.css", { tagName: "LINK" } as Element)).toBe("/assets/main.css");
    expect(maskAttribute("class", "btn")).toBe("btn");
    expect(maskAttribute("style", "color: red; background-image: url(\"https://cdn.example/sam.jpg?sig=s3cret\")")).toBe(
      "color: red; background-image: url()",
    );
    expect(maskAttribute("style", 'background:url("https://x.test/a(1).jpg?sig=s3cret")')).toBe("background:url()");
    expect(maskAttribute("style", "background:url(https://x.test/a.jpg?sig=s3cret)")).toBe("background:url()");
    expect(maskAttribute("style", 'background-image:image-set("https://x.test/b.jpg?sig=s3cret" 1x)')).toBe(
      'background-image:image-set("" 1x)',
    );
  });

  it("identifies by the user id alone, once, and resets when it's gone", async () => {
    enable();
    setAnalyticsUser("user_01ABC"); // before init: held until it's ready
    await initAnalytics();
    setAnalyticsUser("user_01ABC");
    expect(ph.identify).toHaveBeenCalledTimes(1);
    expect(ph.identify.mock.calls[0]).toEqual(["user_01ABC"]);
    setAnalyticsUser(null);
    expect(ph.reset).toHaveBeenCalledTimes(1);
  });

  it("tags events again after reset() clears them, so signing out keeps them", async () => {
    enable({ VITE_DEPLOY_ENVIRONMENT: "myapp" });
    await initAnalytics();
    setAnalyticsUser("user_01ABC");
    ph.register.mockClear();
    setAnalyticsUser(null);
    expect(ph.register).toHaveBeenCalledWith(expect.objectContaining({ deployment_environment: "myapp", $geoip_disable: true }));
    expect(ph.reset.mock.invocationCallOrder[0]).toBeLessThan(ph.register.mock.invocationCallOrder[0]);
  });

  it("sends events tracked while posthog-js loads, after the user is identified", async () => {
    enable();
    const loading = initAnalytics();
    setAnalyticsUser("user_01ABC");
    trackAny("invite_accepted", {});
    expect(ph.capture).not.toHaveBeenCalled();
    await loading;
    expect(ph.capture).toHaveBeenCalledWith("invite_accepted", {});
    expect(ph.identify.mock.invocationCallOrder[0]).toBeLessThan(ph.capture.mock.invocationCallOrder[0]);
  });

  it("holds at most 50 early events", async () => {
    enable();
    const loading = initAnalytics();
    for (let i = 0; i < 60; i++) trackAny("note_created", {});
    await loading;
    expect(ph.capture).toHaveBeenCalledTimes(50);
  });

  it("captures a named event with its properties", async () => {
    enable();
    await initAnalytics();
    trackAny("note_created", { source: "quick_add" });
    expect(ph.capture).toHaveBeenCalledWith("note_created", { source: "quick_add" });
  });

  // Recorded page content arrives gzipped, out of scrub()'s reach: the
  // attribute and text masks above keep secrets out of it instead.
  it("scrubs secrets from what it sends in the clear, a recording's page address included", async () => {
    enable();
    SECRET_PATHS.push("/invite/");
    await initAnalytics();
    const beforeSend = ph.init.mock.calls[0][1].before_send;
    const out = beforeSend({
      event: "$snapshot",
      properties: {
        $current_url: "https://app.example.com/invite/abc123?code=xyz&state=s1",
        $snapshot_data: [{ type: 4, data: { href: "https://app.example.com/?token=t0k" } }],
        count: 3,
      },
    });
    expect(out.properties.count).toBe(3);
    const pageview = beforeSend({ event: "$pageview", properties: { title: "Sam's chores", $pathname: "/" } });
    expect(pageview.properties).toEqual({ $pathname: "/" });
    expect(JSON.stringify(out)).not.toMatch(/abc123|xyz|s1|t0k/);
  });
});
