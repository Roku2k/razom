export type MigrationEnv = Record<string, string | undefined>;

/** Migrations run only on the dev branch deployment of the Roku2k repo (spec 00, section 4). */
export function shouldMigrate(env: MigrationEnv): "run" | "skip" {
  return env.VERCEL_ENV === "preview" &&
    env.VERCEL_GIT_COMMIT_REF === "dev" &&
    env.VERCEL_GIT_REPO_OWNER === "Roku2k"
    ? "run"
    : "skip";
}
