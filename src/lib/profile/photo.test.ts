import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { photos, users } from "@/db/schema";
import { setClock } from "@/lib/auth/clock";
import { SECRET, createTestDb, fakeServices, makeDeps, resetTables, useClock, type TestDb } from "@/lib/auth/test-helpers";
import { createUser, getPhoto, json, putPhoto } from "./test-helpers";

let test: TestDb;
let deps: ReturnType<typeof makeDeps>;

beforeAll(async () => {
  test = await createTestDb();
});
afterAll(async () => {
  await test.client.close();
});
beforeEach(async () => {
  await resetTables(test);
  deps = makeDeps(test, fakeServices());
  vi.stubEnv("AUTH_SECRET", SECRET);
  useClock();
});
afterEach(() => {
  setClock(null);
  vi.unstubAllEnvs();
});

const solid = (w: number, h: number, channels: 3 | 4 = 3) =>
  sharp({
    create: { width: w, height: h, channels, background: channels === 4 ? { r: 40, g: 90, b: 160, alpha: 1 } : "#336699" },
  });
const jpg = (w = 600, h = 500) => solid(w, h).jpeg().toBuffer();
const png = (w = 600, h = 500) => solid(w, h).png().toBuffer();

async function upload(token: string, file?: Uint8Array, name?: string) {
  return putPhoto(deps, token, file, name);
}
async function stored(userId: string) {
  const [row] = await test.db.select().from(photos).where(eq(photos.userId, userId));
  return row;
}

describe("PUT /me/photo", () => {
  it("AC-02-15: JPG, PNG and WebP are accepted, also with a wrong file name", async () => {
    const u = await createUser(test);
    const files = [await jpg(), await png(), await solid(600, 500).webp().toBuffer()];
    for (const file of files) {
      const res = await upload(u.token, file, "notes.txt");
      expect(res.status).toBe(200);
      expect((await json(res)).photoUrl).toMatch(/^\/api\/v1\/photos\/[0-9a-f-]{36}$/);
    }
  });

  it("AC-02-15: a GIF, a PDF, a text file and a JPG cut in half give 415", async () => {
    const u = await createUser(test);
    const gif = await solid(600, 500).gif().toBuffer();
    const whole = await sharp(randomBytes(800 * 800 * 3), { raw: { width: 800, height: 800, channels: 3 } })
      .jpeg()
      .toBuffer();
    for (const bad of [gif, Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n"), Buffer.from("hello"), whole.subarray(0, whole.length / 2), Buffer.alloc(0)]) {
      const res = await upload(u.token, bad, "photo.jpg");
      expect(res.status).toBe(415);
      expect((await json(res)).error.code).toBe("UNSUPPORTED_FORMAT");
    }
    expect(await stored(u.id)).toBeUndefined();
  });

  it("AC-02-15: no multipart body or no file in photo gives 400; of several files the first is used", async () => {
    const u = await createUser(test);
    const none = await putPhoto(deps, u.token);
    expect(none.status).toBe(400);
    expect((await json(none)).error.code).toBe("VALIDATION_ERROR");
    const text = new FormData();
    text.append("photo", "just text");
    const { handleUploadPhoto } = await import("./index");
    const asText = await handleUploadPhoto(
      new Request("http://localhost/api/v1/me/photo", { method: "PUT", headers: { authorization: `Bearer ${u.token}` }, body: text }),
      deps,
    );
    expect(asText.status).toBe(400);
    const json400 = await handleUploadPhoto(
      new Request("http://localhost/api/v1/me/photo", {
        method: "PUT",
        headers: { authorization: `Bearer ${u.token}`, "content-type": "application/json" },
        body: "{}",
      }),
      deps,
    );
    expect(json400.status).toBe(400);

    const form = new FormData();
    form.append("photo", new File([new Uint8Array(await png(700, 450))], "a.png"));
    form.append("photo", new File([new Uint8Array(Buffer.from("not an image"))], "b.png"));
    const res = await handleUploadPhoto(
      new Request("http://localhost/api/v1/me/photo", { method: "PUT", headers: { authorization: `Bearer ${u.token}` }, body: form }),
      deps,
    );
    expect(res.status).toBe(200);
    // and if the first file is empty it is 415, whatever follows
    const empty = new FormData();
    empty.append("photo", new File([], "a.png"));
    empty.append("photo", new File([new Uint8Array(await png())], "b.png"));
    const res2 = await handleUploadPhoto(
      new Request("http://localhost/api/v1/me/photo", { method: "PUT", headers: { authorization: `Bearer ${u.token}` }, body: empty }),
      deps,
    );
    expect(res2.status).toBe(415);
  });

  it("AC-02-16: pictures are shrunk to 1080 px, never enlarged; below 400 px is too small", async () => {
    const u = await createUser(test);
    const size = async (file: Buffer) => {
      const res = await upload(u.token, file);
      return { res, meta: res.status === 200 ? await sharp((await stored(u.id)).data).metadata() : null };
    };
    const big = await size(await jpg(3000, 2000));
    expect([big.meta!.format, big.meta!.width, big.meta!.height]).toEqual(["jpeg", 1080, 720]);
    const tall = await size(await jpg(2000, 3000));
    expect([tall.meta!.width, tall.meta!.height]).toEqual([720, 1080]);
    const small = await size(await png(600, 500));
    expect([small.meta!.width, small.meta!.height]).toEqual([600, 500]);
    expect((await size(await png(400, 400))).res.status).toBe(200);
    for (const [w, h] of [[399, 800], [800, 399]]) {
      const res = (await size(await png(w, h))).res;
      expect(res.status).toBe(400);
      expect((await json(res)).error.code).toBe("IMAGE_TOO_SMALL");
    }
  });

  it("AC-02-38: the server makes 4000 × 1000 into 1600 × 400, keeps 1600 × 400, and turns before it measures", async () => {
    const u = await createUser(test);
    const size = async (file: Buffer) => {
      expect((await upload(u.token, file)).status).toBe(200);
      const meta = await sharp((await stored(u.id)).data).metadata();
      return [meta.width, meta.height];
    };
    expect(await size(await jpg(4000, 1000))).toEqual([1600, 400]);
    expect(await size(await jpg(1600, 400))).toEqual([1600, 400]);
    expect(await size(await jpg(4000, 3001))).toEqual([1080, 810]);
    const lying = await solid(4000, 1000).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    expect(await size(lying)).toEqual([400, 1600]);
  });

  it("AC-02-16: 4,194,304 bytes are accepted and one byte more gives 413", async () => {
    const u = await createUser(test);
    const base = await png(800, 800);
    const exact = Buffer.concat([base, Buffer.alloc(4_194_304 - base.length)]);
    expect(exact.length).toBe(4_194_304);
    expect((await upload(u.token, exact)).status).toBe(200);
    const over = Buffer.concat([exact, Buffer.alloc(1)]);
    const res = await upload(u.token, over);
    expect(res.status).toBe(413);
    expect((await json(res)).error.code).toBe("FILE_TOO_LARGE");
  });

  it("AC-02-16: 50 million pixels are accepted, one row more gives 413", { timeout: 60_000 }, async () => {
    const u = await createUser(test);
    expect((await upload(u.token, await png(10_000, 5_000))).status).toBe(200);
    const res = await upload(u.token, await png(10_000, 5_001));
    expect(res.status).toBe(413);
    expect((await json(res)).error.code).toBe("FILE_TOO_LARGE");
  });

  it("AC-02-17: orientation is applied and EXIF, GPS, XMP and IPTC are gone", async () => {
    const u = await createUser(test);
    const marked = await solid(600, 500)
      .withExif({ IFD0: { Copyright: "secret" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "50/1 27/1 0/1" } })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    const before = await sharp(marked).metadata();
    expect(before.exif).toBeDefined();
    expect(before.orientation).toBe(6);
    expect((await upload(u.token, marked)).status).toBe(200);
    const data = (await stored(u.id)).data;
    const meta = await sharp(data).metadata();
    expect([meta.width, meta.height]).toEqual([500, 600]);
    expect(meta.exif).toBeUndefined();
    expect(meta.xmpAsString).toBeUndefined();
    expect(meta.iptc).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
    expect(data.includes(Buffer.from("secret"))).toBe(false);
    expect(data.includes(Buffer.from("Exif"))).toBe(false);
    expect(data.includes(Buffer.from("http://ns.adobe.com/xap"))).toBe(false);
    expect(data.includes(Buffer.from("Photoshop"))).toBe(false);
  });

  it("AC-02-17: a transparent pixel comes out white, CMYK comes out as RGB, an animated WebP as its first frame", async () => {
    const u = await createUser(test);
    const clear = await sharp({ create: { width: 500, height: 500, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
    await upload(u.token, clear);
    const { data } = await sharp((await stored(u.id)).data).raw().toBuffer({ resolveWithObject: true });
    expect(data[0]).toBeGreaterThanOrEqual(253);
    expect(data[1]).toBeGreaterThanOrEqual(253);
    expect(data[2]).toBeGreaterThanOrEqual(253);

    const cmyk = await solid(600, 500).toColourspace("cmyk").jpeg().toBuffer();
    expect((await sharp(cmyk).metadata()).space).toBe("cmyk");
    expect((await upload(u.token, cmyk)).status).toBe(200);
    const m = await sharp((await stored(u.id)).data).metadata();
    expect([m.space, m.channels]).toEqual(["srgb", 3]);

    const red = Buffer.alloc(500 * 500 * 3);
    const blue = Buffer.alloc(500 * 500 * 3);
    for (let i = 0; i < red.length; i += 3) {
      red[i] = 255;
      blue[i + 2] = 255;
    }
    const animated = await sharp(Buffer.concat([red, blue]), { raw: { width: 500, height: 1000, channels: 3, pageHeight: 500 } })
      .webp({ loop: 0, delay: [100, 100] })
      .toBuffer();
    expect((await sharp(animated, { animated: true }).metadata()).pages).toBe(2);
    expect((await upload(u.token, animated)).status).toBe(200);
    const out = sharp((await stored(u.id)).data);
    const info = await out.metadata();
    expect([info.width, info.height]).toEqual([500, 500]);
    const px = await out.raw().toBuffer();
    expect(px[0]).toBeGreaterThan(200);
    expect(px[2]).toBeLessThan(60);
  });

  it("AC-02-18: a new photo gets a new address, the old one gives 404, one row per user, deleted with the user", async () => {
    const u = await createUser(test);
    const first = (await json(await upload(u.token, await png()))).photoUrl as string;
    const second = (await json(await upload(u.token, await png(500, 500)))).photoUrl as string;
    expect(second).not.toBe(first);
    expect((await getPhoto(deps, u.token, first.split("/").pop()!)).status).toBe(404);
    expect((await getPhoto(deps, u.token, second.split("/").pop()!)).status).toBe(200);
    expect(await test.db.select().from(photos)).toHaveLength(1);
    await Promise.all([upload(u.token, await png()), upload(u.token, await png())]);
    expect(await test.db.select().from(photos)).toHaveLength(1);
    await test.db.delete(users).where(eq(users.id, u.id));
    expect(await test.db.select().from(photos)).toHaveLength(0);
  });
});

describe("GET /photos/{id}", () => {
  it("AC-02-19: the owner gets the JPEG with the headers, and 304 for the right If-None-Match", async () => {
    const u = await createUser(test);
    const id = ((await json(await upload(u.token, await png()))).photoUrl as string).split("/").pop()!;
    const res = await getPhoto(deps, u.token, id);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("cache-control")).toBe("private, no-cache");
    expect(res.headers.get("etag")).toBe(`"${id}"`);
    expect(Buffer.from(await res.arrayBuffer()).equals((await stored(u.id)).data)).toBe(true);
    for (const match of [`"${id}"`, `W/"${id}"`]) {
      const r = await getPhoto(deps, u.token, id, { "if-none-match": match });
      expect(r.status, match).toBe(304);
      expect(await r.text()).toBe("");
      expect(r.headers.get("etag")).toBe(`"${id}"`);
    }
    for (const match of [`"other"`, id, `"${id}", "x"`, "*"]) {
      expect((await getPhoto(deps, u.token, id, { "if-none-match": match })).status, match).toBe(200);
    }
  });

  it("AC-02-19: another account, an unknown ID and abc give the same 404, also with If-None-Match", async () => {
    const owner = await createUser(test);
    const other = await createUser(test, { address: "+380509999999" });
    const id = ((await json(await upload(owner.token, await png()))).photoUrl as string).split("/").pop()!;
    const answers = [];
    for (const token of [other.token]) {
      for (const target of [id, "6f1c2f0e-8a57-4c6e-9d0b-3a1f5c7e2b44", "abc"]) {
        for (const extra of [{}, { "if-none-match": `"${id}"` }] as Record<string, string>[]) {
          const res = await getPhoto(deps, token, target, extra);
          expect(res.status).toBe(404);
          answers.push(await res.text());
        }
      }
    }
    expect(new Set(answers).size).toBe(1);
    expect(JSON.parse(answers[0]).error).toMatchObject({ code: "NOT_FOUND", message: "Не знайдено." });
  });
});
