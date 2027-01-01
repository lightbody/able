// Lists and deletes the Worker's Previews, one per pull request, named
// pr-<n>. Production isn't a Preview, so nothing here can touch it.
function previewsApi({ accountId, apiToken, worker }) {
  const base = `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/workers/${worker}/previews`;
  return (path = "", init = {}) =>
    fetch(`${base}${path}`, { ...init, headers: { Authorization: `Bearer ${apiToken}` } });
}

async function listWorkerPreviews(target) {
  const call = previewsApi(target);
  const names = new Set();
  for (let page = 1; ; page += 1) {
    const res = await call(`?page=${page}&per_page=100`);
    // No Worker yet, so no Previews.
    if (res.status === 404) return [];
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    const { result } = await res.json();
    const before = names.size;
    for (const preview of result ?? []) names.add(preview.name);
    // Ends on an empty page, or one that only repeats.
    if (names.size === before) return [...names];
  }
}

async function deleteWorkerPreview({ name, ...target }) {
  const res = await previewsApi(target)(`/${encodeURIComponent(name)}`, { method: "DELETE" });
  // 404: a docs-only PR never had one, or it's already gone.
  if (res.status === 404) return console.log(`No Preview ${name} to delete`);
  if (!res.ok) throw new Error(`Failed to delete Preview ${name}: ${res.status} ${await res.text()}`);
  console.log(`Deleted Preview ${name}`);
}

module.exports = { listWorkerPreviews, deleteWorkerPreview };
