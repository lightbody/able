// Deletes a closed PR's Neon branch through Neon's API. Neon's own action
// installs its CLI globally, which a self-hosted runner may not allow.
//
// A branch that's already gone (or never existed: a docs-only PR gets none)
// is success. Anything else throws, because leftover branches count towards
// the project's limit, and at the limit no new Preview can be created.
const RETRY_STATUSES = new Set([423, 429, 500, 502, 503, 504]);

async function deleteNeonPreviewBranch({ apiKey, projectId, branch, attempts = 6, retryDelayMs = 5000 }) {
  // The same key can delete Production's branch.
  if (!/^preview\/pr-\d+$/.test(branch)) {
    throw new Error(`Refusing to delete "${branch}": not a Preview's branch`);
  }

  const baseUrl = `https://console.neon.tech/api/v2/projects/${projectId}/branches`;
  const headers = { Authorization: `Bearer ${apiKey}`, Accept: "application/json" };

  // Neon answers 423 while it's still working on the branch, as it can be
  // when a PR closes right after a deploy.
  async function request(url, method) {
    for (let attempt = 1; ; attempt += 1) {
      const res = await fetch(url, { method, headers });
      if (!RETRY_STATUSES.has(res.status) || attempt >= attempts) return res;
      console.log(`Neon answered ${res.status} to ${method}, retrying`);
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    }
  }

  // The search also matches part of a name (pr-1 finds pr-11), so the exact
  // name is checked below.
  const list = await request(`${baseUrl}?search=${encodeURIComponent(branch)}&limit=10000`, "GET");
  if (!list.ok) {
    throw new Error(`Failed to look up Neon branch "${branch}": ${list.status} ${await list.text()}`);
  }
  const found = (await list.json()).branches.find((b) => b.name === branch);
  if (!found) {
    console.log(`No Neon branch "${branch}" to delete`);
    return;
  }

  const res = await request(`${baseUrl}/${found.id}`, "DELETE");
  if (!res.ok && res.status !== 404) {
    throw new Error(`Failed to delete Neon branch "${branch}" (${found.id}): ${res.status} ${await res.text()}`);
  }
  console.log(`Deleted Neon branch "${branch}" (${found.id})`);
}

module.exports = { deleteNeonPreviewBranch };
