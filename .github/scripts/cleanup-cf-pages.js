// Lists and deletes Cloudflare Pages preview deployments. Scoped to
// env=preview so production deployments are never even listed, let alone
// touched.
function deploymentsApi({ accountId, apiToken, projectName }) {
  return {
    baseUrl: `https://api.cloudflare.com/client/v4/accounts/${accountId}/pages/projects/${projectName}/deployments`,
    headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" },
  };
}

async function listCloudflarePreviewDeployments(project) {
  const { baseUrl, headers } = deploymentsApi(project);
  const found = [];
  for (let page = 1; ; page += 1) {
    const res = await fetch(`${baseUrl}?env=preview&page=${page}&per_page=25`, { headers });
    if (!res.ok) {
      throw new Error(`Failed to list deployments (page ${page}): ${res.status} ${await res.text()}`);
    }
    const body = await res.json();
    const deployments = body.result ?? [];
    for (const d of deployments) {
      found.push({ id: d.id, branch: d.deployment_trigger?.metadata?.branch });
    }
    const perPage = body.result_info?.per_page ?? 25;
    const totalPages = Math.ceil((body.result_info?.total_count ?? 0) / perPage);
    if (page >= totalPages || deployments.length === 0) return found;
  }
}

async function deleteCloudflarePreviewDeployments({ branch, ...project }) {
  const { baseUrl, headers } = deploymentsApi(project);
  const toDelete = (await listCloudflarePreviewDeployments(project)).filter((d) => d.branch === branch);

  const failures = [];
  for (const { id } of toDelete) {
    // force=true: allows deleting aliased non-production deployments,
    // which includes the most recent deployment for a closed PR's branch.
    const res = await fetch(`${baseUrl}/${id}?force=true`, { method: "DELETE", headers });
    // 404: already gone.
    if (!res.ok && res.status !== 404) failures.push(`${id}: ${res.status} ${await res.text()}`);
  }
  console.log(
    `Deleted ${toDelete.length - failures.length}/${toDelete.length} preview deployment(s) for branch "${branch}"`,
  );
  if (failures.length > 0) throw new Error(`Failed to delete deployments: ${failures.join("; ")}`);
}

module.exports = { listCloudflarePreviewDeployments, deleteCloudflarePreviewDeployments };
