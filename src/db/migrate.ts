import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { runMigrationStep } from "./run-migrations";

async function apply(url: string) {
  const pool = new Pool({ connectionString: url });
  try {
    await migrate(drizzle(pool), {
      migrationsFolder: path.join(process.cwd(), "src/db/migrations"),
    });
  } finally {
    await pool.end();
  }
}

runMigrationStep({
  env: process.env,
  apply,
  log: (message) => console.log(message),
}).then((code) => process.exit(code));
