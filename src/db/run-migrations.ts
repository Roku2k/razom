import { shouldMigrate, type MigrationEnv } from "./migrate-decision";

function redact(text: string, env: MigrationEnv): string {
  let out = text.replace(/postgres(ql)?:\/\/\S+/gi, "[redacted]");
  for (const key of ["DATABASE_URL", "DATABASE_URL_UNPOOLED"]) {
    const value = env[key];
    if (value) out = out.split(value).join("[redacted]");
  }
  return out;
}

/** Returns the process exit code. `apply` runs the migrations against the given URL. */
export async function runMigrationStep(deps: {
  env: MigrationEnv;
  apply: (url: string) => Promise<void>;
  log: (message: string) => void;
}): Promise<number> {
  const { env, apply, log } = deps;
  if (shouldMigrate(env) === "skip") {
    log("Migrations skipped");
    return 0;
  }
  const url = env.DATABASE_URL_UNPOOLED?.trim();
  if (!url) {
    log("DATABASE_URL_UNPOOLED is not set");
    return 1;
  }
  try {
    await apply(url);
    log("Migrations applied");
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log(`Migration failed: ${redact(message, env)}`);
    return 1;
  }
}
