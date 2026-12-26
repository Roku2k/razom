import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { shouldMigrate } from "./migrate-decision";
import { runMigrationStep } from "./run-migrations";

const RUN = {
  VERCEL_ENV: "preview",
  VERCEL_GIT_COMMIT_REF: "dev",
  VERCEL_GIT_REPO_OWNER: "Roku2k",
};

describe("migration decision", () => {
  it("AC-01-6: the three expected values return run", () => {
    expect(shouldMigrate(RUN)).toBe("run");
  });

  it("AC-01-7: any missing or different variable returns skip", () => {
    expect(shouldMigrate({ ...RUN, VERCEL_GIT_COMMIT_REF: "feature/x" })).toBe("skip");
    expect(shouldMigrate({ ...RUN, VERCEL_GIT_COMMIT_REF: "release" })).toBe("skip");
    expect(
      shouldMigrate({ ...RUN, VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main" }),
    ).toBe("skip");
    expect(shouldMigrate({ ...RUN, VERCEL_GIT_REPO_OWNER: "other" })).toBe("skip");
    expect(shouldMigrate({ ...RUN, VERCEL_ENV: undefined })).toBe("skip");
    expect(shouldMigrate({})).toBe("skip");
  });
});

describe("migration step", () => {
  it("AC-01-8: missing DATABASE_URL_UNPOOLED fails with message", async () => {
    const log = vi.fn();
    const apply = vi.fn();
    const code = await runMigrationStep({ env: RUN, apply, log });
    expect(code).toBe(1);
    expect(log).toHaveBeenCalledWith("DATABASE_URL_UNPOOLED is not set");
    expect(apply).not.toHaveBeenCalled();
  });

  it("AC-01-9: failed migration exits non-zero and hides connection string", async () => {
    const url = "postgres://user:secret@host/db";
    const log = vi.fn();
    const code = await runMigrationStep({
      env: { ...RUN, DATABASE_URL_UNPOOLED: url },
      apply: async () => {
        throw new Error(`relation broke at ${url}`);
      },
      log,
    });
    expect(code).not.toBe(0);
    const out = JSON.stringify(log.mock.calls);
    expect(out).toContain("relation broke");
    expect(out).not.toContain("secret");
    expect(out).not.toContain(url);
  });

  it("Section 4: skip case prints Migrations skipped and succeeds", async () => {
    const log = vi.fn();
    const apply = vi.fn();
    expect(await runMigrationStep({ env: {}, apply, log })).toBe(0);
    expect(log).toHaveBeenCalledWith("Migrations skipped");
    expect(apply).not.toHaveBeenCalled();
  });

  it("EC-01-4: run case with nothing pending succeeds and logs success", async () => {
    const url = "postgres://user:secret@host/db";
    const log = vi.fn();
    const apply = vi.fn().mockResolvedValue(undefined);
    const code = await runMigrationStep({
      env: { ...RUN, DATABASE_URL_UNPOOLED: url },
      apply,
      log,
    });
    expect(code).toBe(0);
    expect(apply).toHaveBeenCalledWith(url);
    expect(log).toHaveBeenCalledWith("Migrations applied");
  });

  it("AC-01-10: build script runs migration after next build, only on success", () => {
    const { scripts } = JSON.parse(readFileSync("package.json", "utf8"));
    const build: string = scripts.build;
    expect(build).toMatch(/^next build && .*migrate/);
    expect(build.indexOf("next build")).toBeLessThan(build.indexOf("migrate"));
  });
});
