import { describe, expect, it, vi } from "vitest";

describe("db import", () => {
  it("AC-01-12: importing src/db without database variables does not throw", async () => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("DATABASE_URL_UNPOOLED", "");
    const mod = await import("./index");
    expect(mod.isDatabaseConfigured()).toBe(false);
    vi.unstubAllEnvs();
  });
});
