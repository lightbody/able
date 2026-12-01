// POST /e2e/init/:dataset loads a named dataset (e2e/datasets.ts) for the
// signed-in Test User, so a browser test can start from a known state.
//
// Three checks keep it to Test Users on Previews:
// 1. It exists only where E2E_DATASETS=on, which deploy-backend sets for
//    Previews only. Production never registers it: every request is a 404.
// 2. The caller's access token must carry the claim urn:able:e2e = "true".
//    WorkOS's JWT template copies it from user metadata, which only
//    WORKOS_API_KEY can set, so only Test Users made by browser tests
//    have it (SECRETS.md, "Test Users").
// 3. It only ever seeds the caller's own account: the user id comes from
//    the verified token, never from the request.
import type { FastifyInstance } from "fastify";
import { identify } from "../auth.js";
import type { AppContext } from "../context.js";
import { DATASETS, type Dataset } from "../e2e/datasets.js";
import { AppError } from "../errors.js";

export const E2E_CLAIM = "urn:able:e2e";

export function registerE2eRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  datasets: Record<string, Dataset> = DATASETS,
): void {
  app.post<{ Params: { dataset: string } }>("/e2e/init/:dataset", async (req, reply) => {
    const { userId, claims } = await identify(ctx, req);
    if (claims[E2E_CLAIM] !== "true") throw AppError.forbidden("not_a_test_user");
    const dataset = Object.hasOwn(datasets, req.params.dataset) ? datasets[req.params.dataset] : undefined;
    if (!dataset) throw AppError.notFound("unknown_dataset");
    await dataset.load(ctx, userId);
    return reply.send({ dataset: req.params.dataset });
  });
}
