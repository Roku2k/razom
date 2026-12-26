export const HEALTH_TIMEOUT_MS = 5000;

export type HealthResult = {
  status: 200 | 503;
  body: { database: "ok" | "error" | "not_configured" };
};

export async function checkHealth(deps: {
  configured: boolean;
  query: () => Promise<unknown>;
  log?: (message: string) => void;
  timeoutMs?: number;
}): Promise<HealthResult> {
  if (!deps.configured) {
    return { status: 200, body: { database: "not_configured" } };
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error("timeout")),
        deps.timeoutMs ?? HEALTH_TIMEOUT_MS,
      );
    });
    await Promise.race([deps.query(), timeout]);
    return { status: 200, body: { database: "ok" } };
  } catch {
    // Never log the error itself: its message may contain a connection string.
    deps.log?.("Database health check failed");
    return { status: 503, body: { database: "error" } };
  } finally {
    clearTimeout(timer);
  }
}
