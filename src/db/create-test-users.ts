import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import type { Db } from "@/lib/auth/deps";
import { runTestUsersStep } from "./test-users";

runTestUsersStep({
  env: process.env,
  connect: (url) => {
    const pool = new Pool({ connectionString: url, connectionTimeoutMillis: 10_000 });
    pool.on("error", () => {}); // a lost idle connection must not stop the build
    return { db: drizzle(pool) as unknown as Db, close: () => pool.end() };
  },
  log: (message) => console.log(message),
}).then(() => process.exit(0));
