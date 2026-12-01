// After the run: delete any test user a worker made but didn't get to
// delete (a worker that crashed, say). Each worker deletes its own as it
// finishes, and leaves a marker file only while its user exists.
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { authDir, deleteTestUser } from "./sign-in";

export default async function deleteTestUsers(): Promise<void> {
  if (!existsSync(authDir)) return;
  let failed = 0;
  for (const file of readdirSync(authDir).filter((f) => f.endsWith(".user"))) {
    try {
      await deleteTestUser(readFileSync(path.join(authDir, file), "utf8").trim());
    } catch {
      failed++;
    }
  }
  rmSync(authDir, { recursive: true, force: true });
  if (failed > 0) console.log(`Couldn't delete ${failed} test user(s): look for e2e+ users in the WorkOS dashboard.`);
}
