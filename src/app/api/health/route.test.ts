import { afterEach, describe, expect, it, vi } from "vitest";

const execute = vi.fn();
const calls: string[] = [];
const connection = vi.fn(async () => {
  calls.push("connection");
});
vi.mock("next/server", () => ({ connection: () => connection() }));
vi.mock("@/db", () => ({
  isDatabaseConfigured: () => {
    calls.push("isDatabaseConfigured");
    return Boolean(process.env.DATABASE_URL?.trim());
  },
  getDb: () => ({ execute }),
}));

import { GET } from "./route";

afterEach(() => {
  vi.unstubAllEnvs();
  execute.mockReset();
  connection.mockClear();
  calls.length = 0;
});

describe("GET /api/health", () => {
  it("AC-01-5: connection() is called before the database check", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://fake");
    execute.mockResolvedValueOnce([]);
    await GET();
    expect(connection).toHaveBeenCalledTimes(1);
    expect(calls[0]).toBe("connection");
    expect(calls.indexOf("connection")).toBeLessThan(
      calls.indexOf("isDatabaseConfigured"),
    );
  });

  it("AC-01-5: every answer has Cache-Control no-store", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://fake");
    execute.mockResolvedValueOnce([]);
    const ok = await GET();
    execute.mockRejectedValueOnce(new Error("boom"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const bad = await GET();
    vi.stubEnv("DATABASE_URL", "");
    const none = await GET();
    expect([ok.status, bad.status, none.status]).toEqual([200, 503, 200]);
    for (const r of [ok, bad, none]) {
      expect(r.headers.get("Cache-Control")).toBe("no-store");
    }
    expect(await none.json()).toEqual({ database: "not_configured" });
  });
});
