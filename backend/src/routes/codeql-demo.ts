// DO NOT MERGE. A deliberate SQL injection, to see CodeQL flag it on a
// pull request. Nothing imports this file.
import type { FastifyInstance } from "fastify";
import { Pool } from "pg";

const pool = new Pool();

export function registerCodeqlDemoRoutes(app: FastifyInstance): void {
  app.get("/codeql-demo", async (req) => {
    const { name } = req.query as { name: string };
    // Builds SQL from the query string: CodeQL should flag this line.
    const result = await pool.query(`SELECT * FROM greetings WHERE author = '${name}'`);
    return result.rows;
  });
}
