---
name: analytics
description: Plan, name, add and read My App's product analytics events (PostHog). Use when writing a Spec's "Analytics" section, building or changing a feature that people use, adding a track() call, reviewing a PR for missing events, or asking how people use the app (which features, how often, where they drop off) before building or changing something.
---

# Product analytics

My App sends product analytics to PostHog: which features people use, and
how. This answers what *people* do, not how the *system* behaves (errors,
latency, load): "is anyone using it?", not "is it broken?".
<!-- able:begin observability -->
That's Grafana's job: the `observability` skill.
<!-- able:end -->

## What the app sends

- A `$pageview` on each route change, and `$pageleave`.
- The **named events** in `AnalyticsEvents`
  (`frontend/src/analytics.ts`), each sent with `track()`.
- Session replay, only if `.github/deploy.env` has
  `POSTHOG_SESSION_REPLAY=on`: every text, input and attribute but
  layout masked (labels, titles, alt text and links too, and addresses in
  styles), and no console, network headers or bodies, or canvas, whatever
  the project's settings. Recordings are compressed before `privacy.ts` sees them, so the
  masks are what keep secrets out: never add an attribute to
  `LAYOUT_ATTRIBUTES` that can hold content.

Nothing else. No autocapture, heatmaps, rage or dead clicks, surveys,
error tracking or feature flags. Don't turn any of
them on: they collect first and ask questions later, which is noisy, and
collects more about people than the app needs.

Every event carries `deployment_environment` (`<APP_HANDLE>` for
Production, `<APP_HANDLE>-pr<n>` for a Preview, `development` locally)
and `app_version` (the commit). A known person is identified by an
opaque user id alone. Nothing is stored on the device, so each page
load starts a new anonymous id, which is never joined to the person. What
a page load sends before the person is identified, often its first
pageview, stays anonymous: count identified people ("Reading it").

## Designing events

An event exists to answer a question someone will ask about the feature.
If you can't say the question, don't add the event.

- **One event per meaningful outcome,** the thing the feature is for:
  `note_created`, `invite_accepted`, `export_downloaded`. Not each click,
  keystroke, open or hover on the way there.
- **Send it after the outcome happened:** once the write succeeded, not
  when the button was pressed. A failure isn't an event.
- **Names are `object_action`:** snake_case, the object first, the
  action in the past tense (`list_shared`, not `shareList` or
  `clicked_share_button`). Reuse an object's existing name: grep
  `AnalyticsEvents` first.
- **Properties are shapes, never content.** Small fixed sets: an enum
  (`source: "link" | "email"`), a boolean, a count, a size bucket. Never
  text people typed, names, emails, ids (people, records, groups), URLs
  or anything from the request. PostHog already has the user and page.
- **Few properties.** Add one only when the Spec's question needs it
  to split the numbers ("from which entry point?").
- **Never rename or reuse an event.** History is keyed on the name.
  To change what it means, add a new one and stop sending the old one.
- **A typed registry.** Each event is an entry in `AnalyticsEvents`, with
  a comment naming its Spec and question. `track()` accepts only those
  names and their properties, so a typo fails the build.

A typical feature has one to three events. A feature with none is fine
when no one will ask how it's used, but the Spec says so.

## Adding one

1. **Plan it in the Spec.** The feature's Spec has an "Analytics"
   section: each event, its properties, and the question it answers.
   Events are reviewed with the rest of the Spec. A change with no Spec
   (a small feature) lists them in the PR description.
2. **Register it** in `AnalyticsEvents` in `frontend/src/analytics.ts`.
3. **Send it** with `track("note_created", { source: "quick_add" })`
   where the outcome is known: after the API call resolves.
4. **Test it** where the feature's tests can: mock `./analytics` and
   expect `track` to have been called with the event and its properties.
   Analytics is off in tests and Development (no key), so nothing is sent.
5. **See it on the Preview:** filter on
   `deployment_environment = <APP_HANDLE>-pr<n>`. Browser tests send
   nothing: PostHog drops headless browsers.

Events are sent from the browser only. If an outcome is only known on a
server (a scheduled job, a webhook), say so in the Spec and ask the owner
before sending events from anywhere else.

## Privacy

- `frontend/src/privacy.ts` scrubs secrets from every URL sent (an OAuth
  return's `code` and `state`, any `token`). A route with a secret in its path,
  such as `/invite/<token>`, adds its prefix to `SECRET_PATHS` there, in
  the same change that adds the route.
- Never pass anything but the opaque user id to `setAnalyticsUser`.
- Pageviews go without the page's title (`before_send` drops it), and
  PostHog's Logs drop every record, so the console never reaches PostHog.
  Keep both: a title or a log line can hold content.
- No location: the app turns off PostHog's lookup from the IP address
  (`$geoip_disable`), and the project discards IP addresses. Never turn
  either back on without the owner asking.
- Session replay stays off unless the owner turned it on. Never turn it
  on, and never loosen its masking, without the owner asking.

## Reading it

PostHog's MCP server (`.mcp.json`, server `posthog`) is read-only: it
can query but change nothing. Its key is a Claude Code Token limited to
this app's PostHog project. It may be missing or revoked: if the server
isn't connected or a call fails, say so rather than guessing at usage.

- **`posthog` failed to connect with a 401** (shown at session start):
  the Agent Environment has no key for `mcp.posthog.com`, or it expired
  or was revoked. Tell the user, and offer to ask for a new one: the
  steps are in `SECRETS.md`'s PostHog row (a personal API key, MCP
  Server preset, this project only, Read), then `request_credential`
  for `mcp.posthog.com`. The server loads when a session starts, so it
  connects from the next session; until then, say what you can't check.
- **Any other failure to connect** is PostHog's side or the network:
  say so, and don't reach PostHog another way.

- **Ask in HogQL** (PostHog's SQL over `events` and `persons`), with
  the MCP server's `execute-sql` tool (`read-data-schema` lists events and
  properties first). `query-trends`, `query-funnel` and
  `query-web-stats` answer the common shapes. In Claude Code the server
  may offer them through one `exec` tool. Always filter on
  `properties.deployment_environment = '<APP_HANDLE>'` for Production,
  and say the time range in the answer.
- **Identified people only:** to count people, count
  `distinct person_id` where `properties.$is_identified = true`. Every
  page load starts as a new anonymous visitor, never joined to the person,
  so without that filter one person counts many times over, in pageviews
  above all. Anonymous events count page loads, not people.
- **A Preview's events** are only the testers' own: never draw usage
  conclusions from them.
- **Only the app's own events count:** pageviews, `$pageleave` and the
  names in `AnalyticsEvents`. A project can hold others (PostHog's
  onboarding test events, or what an earlier setup captured): leave them
  out of answers, and if they're still arriving, tell the user rather
  than counting them.
- **Before building a feature,** check how the area it changes is used
  today, and quote the numbers (and their range) in the Spec's "What and
  why" when they matter.

```sql
-- Who used each feature this week (Production)
SELECT event, count() AS times, count(DISTINCT person_id) AS people
FROM events
WHERE properties.deployment_environment = 'myapp'
  AND timestamp > now() - INTERVAL 7 DAY
  AND event NOT LIKE '$%'
  AND properties.$is_identified = true
GROUP BY event ORDER BY people DESC
```

<!-- able:begin backend,observability -->
With `POSTHOG_OTEL=on`, PostHog also holds a copy of the backend's
traces, metrics and logs. Use Grafana (the `observability` skill) for
those all the same: it has the error fingerprints and the health check.
The copy's traces carry each visitor's IP address (`client.address`) and,
when the app knows who they are, their user id. PostHog keeps logs and traces for
14 days by default, which the owner can lengthen for a fee, and its
"Discard client IP data" setting doesn't apply to them. Say so whenever
the option or that retention comes up.
<!-- able:end -->

## Reviewing

The `review` skill's "Analytics" check: a PR that adds or changes
something people do has events planned for it (in its Spec or PR), each
registered and sent after the outcome, named `object_action` in the past
tense, with shape-only properties. Flag a missing event as a question,
not a bug: the owner may have decided no one will ask.
