type Fields = Record<string, unknown>;

export type JsonAnswer = {
  status: number;
  /** The JSON object of the answer, or an empty one. */
  json: Fields;
  /** Its `error` object, or an empty one. */
  error: Fields;
};

const asObject = (v: unknown): Fields => (v && typeof v === "object" ? (v as Fields) : {});

/** Calls the API from the browser. Returns null for no connection or no answer in time. Never logs. */
export async function requestJson(url: string, init: RequestInit, timeoutMs: number): Promise<JsonAnswer | null> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(null);
    }, timeoutMs);
  });
  const request = fetch(url, { ...init, signal: controller.signal })
    .then(async (response): Promise<JsonAnswer> => {
      let body: unknown = null;
      try {
        body = await response.json();
      } catch {
        // No body, or not JSON.
      }
      const json = asObject(body);
      return { status: response.status, json, error: asObject(json.error) };
    })
    .catch(() => null);
  try {
    return await Promise.race([request, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
