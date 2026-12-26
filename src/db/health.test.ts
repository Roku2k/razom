import { afterEach, describe, expect, it, vi } from "vitest";
import { checkHealth } from "./health";

const SECRET = "postgres://user:pass@host/db";

afterEach(() => vi.useRealTimers());

describe("health check", () => {
  it("AC-01-1: query succeeds returns 200 ok", async () => {
    const r = await checkHealth({ configured: true, query: async () => 1 });
    expect(r).toEqual({ status: 200, body: { database: "ok" } });
  });

  it("AC-01-2: error with connection string returns 503 and leaks nothing", async () => {
    const log = vi.fn();
    const r = await checkHealth({
      configured: true,
      query: async () => {
        throw new Error(`cannot connect to ${SECRET}`);
      },
      log,
    });
    expect(r).toEqual({ status: 503, body: { database: "error" } });
    expect(JSON.stringify(r)).not.toContain(SECRET);
    expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET);
  });

  it("AC-01-3: no answer after 5 seconds returns 503", async () => {
    vi.useFakeTimers();
    const p = checkHealth({ configured: true, query: () => new Promise(() => {}) });
    await vi.advanceTimersByTimeAsync(5000);
    expect(await p).toEqual({ status: 503, body: { database: "error" } });
  });

  it("AC-01-4: missing DATABASE_URL returns not_configured without querying", async () => {
    const query = vi.fn();
    const r = await checkHealth({ configured: false, query });
    expect(r).toEqual({ status: 200, body: { database: "not_configured" } });
    expect(query).not.toHaveBeenCalled();
  });
});
