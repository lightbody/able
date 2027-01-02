// Product analytics with PostHog: which features people use, and how.
// How the system itself behaves (errors, latency) belongs elsewhere.
//
// Designed, not collected. The app sends a pageview on each route change
// and the named events listed in AnalyticsEvents, nothing else: no
// autocapture, heatmaps, dead or rage clicks, surveys or error tracking.
// The analytics skill (.claude/skills/analytics/SKILL.md) has the rules
// for adding an event.
//
// Off unless VITE_POSTHOG_KEY is set at build time (frontend.yml passes
// deploy.env's POSTHOG_PROJECT_KEY). The key is public by design: it only
// lets a browser send events to this one project. posthog-js is its own
// chunk, loaded after the first render; a build without the key leaves it
// out altogether.
//
// Privacy:
// - Nothing is stored on the device (persistence "memory"), so there's no
//   cookie banner. Each page load starts a new anonymous id, which
//   identify() leaves apart (reuseAnonymousId): joined, they'd pile up on
//   the person until PostHog's limit on ids. So what a page load sends
//   before identify() isn't linked to the person. (PostHog's
//   cookieless_mode would turn off identify() and session replay.)
// - A known user is identified by their opaque user id only.
// - No location from the IP address ($geoip_disable), and the project
//   discards IP addresses (its "Discard client IP data" setting, SETUP.md).
// - Secrets in URLs are scrubbed from everything sent (privacy.ts).
// - Session replay is off unless the app turned it on (deploy.env's
//   POSTHOG_SESSION_REPLAY=on), and then masks every input, every text and
//   every attribute that isn't layout, and records no console logs.
//   posthog-js gzips recorded page content before before_send sees it, so
//   scrub() can't reach inside it: masking has to keep secrets out.

import type { BeforeSendFn, PostHog } from "posthog-js";
import { useEffect } from "react";
import { scrub, scrubText } from "./privacy";

/**
 * Every event the app sends, and the properties each may carry. Names are
 * object_action, past tense, snake_case. Properties are shapes from small
 * fixed sets (counts, booleans, enums): never content, names, emails or
 * ids. Each event is planned in its feature's Spec ("Analytics"). It may
 * start empty. An entry looks like:
 *
 *   /** docs/specs/notes.md, "Analytics": do people use quick add? *\/
 *   note_created: { source: "quick_add" | "menu" };
 */
export interface AnalyticsEvents {
  // able:begin postgres
  /** docs/specs/greetings.md, "Analytics": do signed-in people post? */
  greeting_posted: Record<string, never>;
  // able:end
}

let posthog: PostHog | undefined;
let pendingUserId: string | null | undefined;
/** Who PostHog was last told about: null while anonymous. */
let identifiedAs: string | null = null;

// Attributes a recording keeps as they are: how the page looks, never what
// it says. Labels, titles, alt text and links carry names and content, so
// anything not listed is masked. rrweb puts inlined stylesheets in _cssText.
const LAYOUT_ATTRIBUTES = new Set(
  (
    "class style type role rel media lang dir hidden disabled rows cols colspan rowspan width height _cssText " +
    "viewBox d cx cy r rx ry x y x1 x2 y1 y2 points transform fill stroke stroke-width stroke-linecap " +
    "stroke-linejoin stroke-dasharray stroke-dashoffset"
  ).split(" "),
);

/** Session replay's mask for one attribute. Exported for tests. */
export function maskAttribute(name: string, value: string, element?: Element): string {
  // A style can hold an address (a background image's signed link), in
  // url() or as a quoted string (image-set): blank quoted strings first,
  // so a ")" inside one can't end url() early, then whatever url() holds.
  if (name === "style") {
    return value
      .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""')
      .replace(/url\((?:\\.|[^)\\])*\)/gi, "url()");
  }
  if (LAYOUT_ATTRIBUTES.has(name)) return value;
  // A stylesheet's address, so the recording still has its styles.
  if (name === "href" && element?.tagName === "LINK") return scrubText(value);
  return "*";
}

const beforeSend: BeforeSendFn = (event) => {
  if (!event) return event;
  // posthog-js adds the page's title to pageviews; an app's titles can
  // name a record or a person, so it never goes.
  if (event.properties) delete event.properties.title;
  return scrub(event);
};

/** Sent with every event; registered again after reset() clears them. */
function registerTags(ph: PostHog): void {
  ph.register({
    // So Previews (and browser-test runs on them) stay out of Production's
    // numbers: "<APP_HANDLE>" or "<APP_HANDLE>-pr<n>".
    deployment_environment: import.meta.env.VITE_DEPLOY_ENVIRONMENT || "development",
    app_version: import.meta.env.VITE_APP_VERSION || "dev",
    // No location looked up from the visitor's IP address: no city,
    // postcode or coordinates on events or people.
    $geoip_disable: true,
  });
}

/** Events tracked while posthog-js loads, sent once it has. */
const MAX_EARLY_EVENTS = 50;
let earlyEvents: [string, Record<string, unknown>][] | undefined;

export async function initAnalytics(): Promise<void> {
  const key = import.meta.env.VITE_POSTHOG_KEY;
  const host = import.meta.env.VITE_POSTHOG_HOST;
  if (!key || !host) return;

  earlyEvents ??= [];
  let ph: PostHog;
  try {
    ({ default: ph } = await import("posthog-js"));
  } catch (error) {
    earlyEvents = undefined;
    throw error;
  }
  ph.init(key, {
    api_host: host,
    persistence: "memory",
    // Despite the name, it only stops identify() joining this page load's
    // anonymous id to the person.
    reuseAnonymousId: true,
    person_profiles: "identified_only",
    // Pageviews on route changes, and the named events: nothing else.
    capture_pageview: "history_change",
    capture_pageleave: true,
    autocapture: false,
    rageclick: false,
    capture_dead_clicks: false,
    enable_heatmaps: false,
    capture_performance: false,
    capture_exceptions: false,
    disable_surveys: true,
    disable_web_experiments: true,
    // Flags belong to a feature-flag Module, if the app ever has one;
    // each request would count against PostHog's free flag requests.
    advanced_disable_feature_flags: true,
    advanced_disable_toolbar_metrics: true,
    // Nothing reads page text or attributes (autocapture is off), but if
    // anything ever does, it gets none.
    mask_all_text: true,
    mask_all_element_attributes: true,
    mask_personal_data_properties: true,
    disable_session_recording: import.meta.env.VITE_POSTHOG_SESSION_REPLAY !== "on",
    // Whatever the project's settings say: replay records no console, no
    // network headers or bodies, and no canvas.
    session_recording: {
      maskAllInputs: true,
      maskTextSelector: "*",
      maskAttributeFn: maskAttribute,
      recordHeaders: false,
      recordBody: false,
      captureCanvas: { recordCanvas: false },
    },
    enable_recording_console_log: false,
    // PostHog's Logs capture the console when the project turns it on, and
    // don't pass through before_send: drop every record.
    logs: { captureConsoleLogs: false, beforeSend: () => null },
    before_send: beforeSend,
  });
  registerTags(ph);

  posthog = ph;
  if (pendingUserId !== undefined) setAnalyticsUser(pendingUserId);
  for (const [event, properties] of earlyEvents ?? []) ph.capture(event, properties);
  earlyEvents = undefined;
}

/**
 * Identifies the user by their opaque id (the auth provider's), or forgets
 * them with null. Never pass anything else: no email, name or role.
 */
export function setAnalyticsUser(userId: string | null): void {
  if (!posthog) {
    pendingUserId = userId;
    return;
  }
  if (userId === identifiedAs) return;
  if (userId) posthog.identify(userId);
  else {
    posthog.reset();
    registerTags(posthog);
  }
  identifiedAs = userId;
}

/** Keeps PostHog's user in step with the app's. `undefined` while loading. */
export function useAnalyticsUser(userId: string | null | undefined): void {
  useEffect(() => {
    if (userId !== undefined) setAnalyticsUser(userId);
  }, [userId]);
}

/**
 * Records one of the named events, once the outcome has happened (after
 * the write succeeds). A no-op while analytics is off.
 */
export function track<E extends keyof AnalyticsEvents>(event: E, properties: AnalyticsEvents[E]): void {
  if (posthog) posthog.capture(event, properties);
  else if (earlyEvents && earlyEvents.length < MAX_EARLY_EVENTS) earlyEvents.push([event, properties]);
}

/** For tests only. */
export function _resetForTests(): void {
  posthog = undefined;
  earlyEvents = undefined;
  pendingUserId = undefined;
  identifiedAs = null;
}
