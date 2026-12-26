import { sql } from "drizzle-orm";
import { connection } from "next/server";
import { getDb, isDatabaseConfigured } from "@/db";
import { checkHealth } from "@/db/health";

export async function GET() {
  await connection();
  const result = await checkHealth({
    configured: isDatabaseConfigured(),
    query: () => getDb().execute(sql`select 1`),
    log: (message) => console.error(message),
  });
  return Response.json(result.body, {
    status: result.status,
    headers: { "Cache-Control": "no-store" },
  });
}
