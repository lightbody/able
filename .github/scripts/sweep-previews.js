// Deletes what's left of Previews whose PR has closed.
// preview-teardown.yml normally does this at once, but GitHub never starts it
// for a PR with merge conflicts, and it gets one try per PR: this catches
// what it missed.
//
// Deletes only what GitHub says belongs to a closed PR. Anything it can't
// look up or delete is left alone, and fails the job once the rest is done.
const { listCloudflarePreviewDeployments, deleteCloudflarePreviewDeployments } = require("./cleanup-cf-pages.js");
const { deleteNeonPreviewBranch } = require("./delete-neon-branch.js"); // able:only postgres

// A PR that has just closed belongs to its own teardown, which may still be
// queued or running.
const GRACE_MS = 60 * 60 * 1000;

async function sweepPreviews({
  github,
  context,
  core,
  pages,
  exec, // able:only backend
  flyBackendApp, // able:only backend
  neonApiKey, // able:only postgres
  neonProjectId, // able:only postgres
}) {
  const failures = [];
  const deleted = [];

  async function attempt(what, fn) {
    try {
      return await fn();
    } catch (err) {
      failures.push(`${what}: ${err.message}`);
      core.error(`${what}: ${err.message}`);
      return undefined;
    }
  }

  // able:begin backend
  async function flyctl(...args) {
    // Left to itself, getExecOutput's error has only the exit code.
    const { exitCode, stdout, stderr } = await exec.getExecOutput("flyctl", args, {
      silent: true,
      ignoreReturnCode: true,
    });
    if (exitCode !== 0) {
      throw new Error(`flyctl ${args.slice(0, 2).join(" ")} exited ${exitCode}: ${stderr.trim()}`);
    }
    return stdout;
  }

  async function listFlyApps() {
    const apps = JSON.parse(await flyctl("apps", "list", "--json"));
    return apps.map((app) => app.Name);
  }
  // able:end

  // able:begin postgres
  async function listNeonBranches() {
    const res = await fetch(
      `https://console.neon.tech/api/v2/projects/${neonProjectId}/branches?limit=10000`,
      { headers: { Authorization: `Bearer ${neonApiKey}`, Accept: "application/json" } },
    );
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    return (await res.json()).branches.map((branch) => branch.name);
  }
  // able:end

  // able:begin backend
  // For something named after its PR's number. The whole name has to match,
  // so Production's never does.
  function numbered(prefix) {
    return {
      isPreview: (name) => name.startsWith(prefix) && /^\d+$/.test(name.slice(prefix.length)),
      pullsOf: async (name) => {
        const pull_number = Number(name.slice(prefix.length));
        return [(await github.rest.pulls.get({ ...context.repo, pull_number })).data];
      },
    };
  }
  // able:end

  const kinds = [
    {
      // Pages knows a deployment's branch, not its PR, and a branch may have
      // had several.
      label: "Pages preview of",
      list: async () => new Set((await listCloudflarePreviewDeployments(pages)).map((d) => d.branch)),
      isPreview: (branch) => Boolean(branch),
      pullsOf: async (branch) => {
        const head = `${context.repo.owner}:${branch}`;
        return (await github.rest.pulls.list({ ...context.repo, head, state: "all", per_page: 100 })).data;
      },
      remove: (branch) => deleteCloudflarePreviewDeployments({ ...pages, branch }),
    },
    // able:begin backend
    {
      label: "Fly app",
      ...numbered(`${flyBackendApp}-pr-`),
      list: listFlyApps,
      remove: (name) => flyctl("apps", "destroy", name, "--yes"),
    },
    // able:end
    // able:begin postgres
    {
      label: "Neon branch",
      ...numbered("preview/pr-"),
      list: listNeonBranches,
      remove: (branch) => deleteNeonPreviewBranch({ apiKey: neonApiKey, projectId: neonProjectId, branch }),
    },
    // able:end
  ];

  const closedForGood = (pr) => pr.state === "closed" && Date.now() - Date.parse(pr.closed_at) > GRACE_MS;

  for (const { label, list, isPreview, pullsOf, remove } of kinds) {
    const names = (await attempt(`Listing each ${label}`, list)) ?? [];
    for (const name of names) {
      if (!isPreview(name)) continue;
      await attempt(`${label} ${name}`, async () => {
        const pulls = await pullsOf(name);
        if (pulls.length === 0 || !pulls.every(closedForGood)) {
          core.info(`Keeping ${label} ${name}: its PR is open, only just closed, or unknown`);
          return;
        }
        await remove(name);
        const numbers = pulls.map((pr) => `#${pr.number}`).join(", ");
        core.warning(`Deleted ${label} ${name}, left behind by ${numbers}`);
        deleted.push(`${label} ${name} (${numbers})`);
      });
    }
  }

  core.summary.addHeading("Leftover Previews", 3);
  if (deleted.length > 0) core.summary.addRaw("Deleted, because no teardown had:").addList(deleted);
  if (failures.length > 0) core.summary.addRaw("Failed, and may be left behind:").addList(failures);
  if (deleted.length + failures.length === 0) core.summary.addRaw("None.");
  await core.summary.write();

  if (failures.length > 0) core.setFailed(`${failures.length} step(s) failed: see the errors above`);
}

module.exports = { sweepPreviews };
