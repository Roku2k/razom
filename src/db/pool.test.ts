import { afterEach, describe, expect, it, vi } from "vitest";

const handlers: Record<string, (error: Error) => void> = {};

vi.mock("pg", () => ({
  Pool: class {
    on(event: string, handler: (error: Error) => void) {
      handlers[event] = handler;
    }
  },
}));

describe("database pool", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.resetModules();
    for (const key of Object.keys(handlers)) delete handlers[key];
  });

  it("pool error listener logs a fixed message and never the error", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://user:secret@host/db");
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { getDb } = await import("./index");
    getDb();
    expect(handlers.error).toBeTypeOf("function");
    expect(() =>
      handlers.error(new Error("connection to postgres://user:secret@host/db terminated")),
    ).not.toThrow();
    expect(spy).toHaveBeenCalledWith("Database pool error");
    expect(JSON.stringify(spy.mock.calls)).not.toContain("secret");
  });
});
