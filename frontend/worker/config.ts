// Prints the Worker's config, from deploy.env's values in the environment.
// frontend.yml runs it just before each deploy:
//
//   node worker/config.ts > wrangler.json
//
// With PR_NUMBER, it's for that pull request's Preview, whose settings are
// those in `previews`: a Preview inherits none of Production's.

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { routes, type DeployEnv, type Settings } from "./routes.ts";

/**
 * The number Cloudflare keeps a limiter's counts under. It's for the whole
 * account, so it comes from the app, the limiter and the pull request:
 * limiters with the same one would share their counts.
 */
function namespaceId(...parts: string[]): string {
  return String(1 + (createHash("sha256").update(parts.join("/")).digest().readUInt32BE() >>> 1));
}

function settings(env: DeployEnv, pr?: string) {
  const all: Settings[] = routes.map((route) => route.settings(env, pr));
  const r2_buckets = all.flatMap((one) => one.r2_buckets ?? []);
  const ratelimits = Object.entries(Object.assign({}, ...all.map((one) => one.limits)) as Record<string, number>).map(
    ([name, limit]) => ({
      name,
      namespace_id: namespaceId(env.APP_HANDLE ?? "", pr ? `pr-${pr}` : "production", name),
      simple: { limit, period: 60 },
    }),
  );
  return {
    vars: Object.assign({}, ...all.map((one) => one.vars)) as Record<string, string>,
    ...(r2_buckets.length > 0 ? { r2_buckets } : {}),
    ...(ratelimits.length > 0 ? { ratelimits } : {}),
  };
}

export function workerConfig(env: DeployEnv, { has404Page = false } = {}) {
  const { APP_HANDLE, PROD_FRONTEND_ORIGIN, MOVING_FROM_PAGES, PR_NUMBER } = env;
  if (!APP_HANDLE || !PROD_FRONTEND_ORIGIN) throw new Error("APP_HANDLE or PROD_FRONTEND_ORIGIN is missing");
  const paths = routes.map(({ prefix }) => `${prefix}*`);
  return {
    name: APP_HANDLE,
    compatibility_date: "2026-12-01",
    // Otherwise Wrangler sends Cloudflare the list of packages in use.
    dependencies_instrumentation: { enabled: false },
    // Once Production has a domain of its own, its workers.dev address is
    // off, so nobody can go round rules set on the domain. While an app
    // moves from Cloudflare Pages, it's how to check the Worker first.
    workers_dev: MOVING_FROM_PAGES === "on" || new URL(PROD_FRONTEND_ORIGIN).hostname.endsWith(".workers.dev"),
    // Previews have their own switch, and always use workers.dev.
    preview_urls: true,
    // A static site is files alone: no code to run, nothing that counts
    // towards Cloudflare's daily limit.
    ...(paths.length > 0 ? { main: "worker/index.ts" } : {}),
    assets: {
      directory: "dist",
      // The app's own pages (/notes/12) aren't files: they get index.html.
      // An app with a public/404.html says it has no such pages, so any
      // unknown address gets that file instead, with status 404.
      not_found_handling: has404Page ? "404-page" : "single-page-application",
      ...(paths.length > 0 ? { binding: "ASSETS", run_worker_first: paths } : {}),
    },
    ...settings(env),
    ...(PR_NUMBER ? { previews: settings(env, PR_NUMBER) } : {}),
  };
}

if (import.meta.main) {
  const has404Page = existsSync(new URL("../public/404.html", import.meta.url));
  console.log(JSON.stringify(workerConfig(process.env, { has404Page }), null, 2));
}
