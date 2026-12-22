// Deletes what's left of Previews whose PR has closed.
// preview-teardown.yml normally does this at once, but it gets one try per
// PR: this catches what it missed.
//
// Deletes only what GitHub says belongs to a closed PR. Anything it can't
// look up or delete is left alone, and fails the job once the rest is done.
const { deleteNeonPreviewBranch } = require("./delete-neon-branch.js"); // able:only postgres

// A PR that has just closed belongs to its own teardown, which may still be
// queued or running.
const GRACE_MS = 60 * 60 * 1000;

async function sweepPreviews({
  github,
  context,
  core,
  exec,
  flyBackendApp,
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

  // The whole name has to match, so Production's never does.
  function previewsIn(names, prefix) {
    return names
      .filter((name) => name.startsWith(prefix) && /^\d+$/.test(name.slice(prefix.length)))
      .map((name) => ({ name, pr: Number(name.slice(prefix.length)) }));
  }

  async function isOrphaned(pr) {
    const { data } = await github.rest.pulls.get({ ...context.repo, pull_number: pr });
    return data.state === "closed" && Date.now() - Date.parse(data.closed_at) > GRACE_MS;
  }

  const kinds = [
    {
      label: "Fly app",
      prefix: `${flyBackendApp}-pr-`,
      list: listFlyApps,
      remove: (name) => flyctl("apps", "destroy", name, "--yes"),
    },
    // able:begin postgres
    {
      label: "Neon branch",
      prefix: "preview/pr-",
      list: listNeonBranches,
      remove: (branch) => deleteNeonPreviewBranch({ apiKey: neonApiKey, projectId: neonProjectId, branch }),
    },
    // able:end
  ];

  for (const { label, prefix, list, remove } of kinds) {
    const names = (await attempt(`Listing each ${label}`, list)) ?? [];
    for (const { name, pr } of previewsIn(names, prefix)) {
      await attempt(`${label} ${name}`, async () => {
        if (!(await isOrphaned(pr))) {
          core.info(`Keeping ${label} ${name}: #${pr} is open or only just closed`);
          return;
        }
        await remove(name);
        core.warning(`Deleted ${label} ${name}, left behind by #${pr}: its teardown missed it`);
        deleted.push(`${label} ${name} (#${pr})`);
      });
    }
  }

  core.summary.addHeading("Leftover Previews", 3);
  if (deleted.length > 0) core.summary.addRaw("Deleted, because their teardown missed them:").addList(deleted);
  if (failures.length > 0) core.summary.addRaw("Failed, and may be left behind:").addList(failures);
  if (deleted.length + failures.length === 0) core.summary.addRaw("None.");
  await core.summary.write();

  if (failures.length > 0) core.setFailed(`${failures.length} step(s) failed: see the errors above`);
}

module.exports = { sweepPreviews };
