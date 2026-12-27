import { randomUUID } from "node:crypto";
import sharp from "sharp";
import type { Db } from "@/lib/auth/deps";
import { now } from "@/lib/auth/clock";
import { makeProfileJpeg } from "@/lib/profile/image";
import { shouldMigrate, type MigrationEnv } from "./migrate-decision";
import { photos, users } from "./schema";

type TestUser = {
  email: string;
  firstName: string;
  birthDate: string;
  gender: "female" | "male";
  interests: string[];
  language: "uk" | "en";
  /** Background of the drawn photo. */
  color: string;
  jobLine?: string;
  icebreakers?: { questionId: string; answer: string }[];
};

/** Twelve made-up people (spec 00-test-sign-in, section 5). */
export const TEST_USERS: readonly TestUser[] = [
  {
    email: "woman1@razom.test", firstName: "Олена", birthDate: "1993-05-14", gender: "female", language: "uk", color: "#cfe8da",
    interests: ["running", "beach", "coffee", "books"], jobLine: "Дизайнерка інтер'єрів",
    icebreakers: [{ questionId: "ideal_saturday", answer: "Пробіжка біля моря, а потім неспішна кава" }],
  },
  {
    email: "woman2@razom.test", firstName: "Марина", birthDate: "1998-11-02", gender: "female", language: "uk", color: "#d5ddf5",
    interests: ["yoga", "travel", "healthy_food"],
  },
  {
    email: "woman3@razom.test", firstName: "Ірина", birthDate: "1988-02-20", gender: "female", language: "en", color: "#ffe08a",
    interests: ["theatre", "art", "wine", "languages", "city_walks"], jobLine: "Teacher of English",
    icebreakers: [
      { questionId: "ask_me", answer: "My trip to the Carpathians" },
      { questionId: "favorite_place", answer: "Lanzheron early in the morning" },
    ],
  },
  {
    email: "woman4@razom.test", firstName: "Софія", birthDate: "2004-08-09", gender: "female", language: "uk", color: "#f7cfd8",
    interests: ["music", "photography", "baking"],
  },
  {
    email: "woman5@razom.test", firstName: "Наталія", birthDate: "1983-04-27", gender: "female", language: "uk", color: "#e3d5f5",
    interests: ["cooking", "history", "hiking", "animals", "psychology", "board_games", "movies"], jobLine: "Лікарка",
    icebreakers: [{ questionId: "best_breakfast", answer: "Сирники з вишневим варенням" }],
  },
  {
    email: "woman6@razom.test", firstName: "Дарина", birthDate: "2001-01-30", gender: "female", language: "en", color: "#cfe0ee",
    interests: ["startups", "design", "technology"],
  },
  {
    email: "man1@razom.test", firstName: "Андрій", birthDate: "1991-09-12", gender: "male", language: "uk", color: "#fff1c7",
    interests: ["cycling", "sailing", "coffee", "technology"], jobLine: "Розробник",
    icebreakers: [{ questionId: "talk_for_hours", answer: "Старе кіно та футбол" }],
  },
  {
    email: "man2@razom.test", firstName: "Максим", birthDate: "1996-06-18", gender: "male", language: "uk", color: "#d8efc2",
    interests: ["football", "kickboxing", "restaurants"],
  },
  {
    email: "man3@razom.test", firstName: "Олег", birthDate: "1985-12-05", gender: "male", language: "en", color: "#f5dcc4",
    interests: ["books", "history", "wine", "travel", "music"], jobLine: "Architect",
    icebreakers: [{ questionId: "learn_this_year", answer: "How to ride a SUP board" }],
  },
  {
    email: "man4@razom.test", firstName: "Дмитро", birthDate: "2005-03-22", gender: "male", language: "uk", color: "#c9e4e8",
    interests: ["board_games", "movies", "running"],
  },
  {
    email: "man5@razom.test", firstName: "Сергій", birthDate: "1982-07-08", gender: "male", language: "uk", color: "#e8e3c9",
    interests: ["photography", "hiking", "cooking", "animals", "beach", "startups"], jobLine: "Власник майстерні",
    icebreakers: [{ questionId: "lately", answer: "Керамікою та старими картами міста" }],
  },
  {
    email: "man6@razom.test", firstName: "Богдан", birthDate: "2000-10-16", gender: "male", language: "en", color: "#dcdfe4",
    interests: ["design", "art", "coffee"],
  },
];

/** A simple drawn figure, stored in the same way as an upload. */
async function drawPhoto(color: string): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800">
    <rect width="800" height="800" fill="${color}"/>
    <circle cx="400" cy="320" r="150" fill="#1c2333"/>
    <ellipse cx="400" cy="760" rx="280" ry="230" fill="#1c2333"/>
  </svg>`;
  return makeProfileJpeg(await sharp(Buffer.from(svg)).png().toBuffer());
}

/** Creates the users that are missing. Existing ones are never changed. Returns how many were created. */
export async function createTestUsers(db: Db): Promise<number> {
  let created = 0;
  for (const { color, ...user } of TEST_USERS) {
    const isNew = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(users)
        .values({ ...user, signInMethod: "email", createdAt: now(), profileCompletedAt: now() })
        .onConflictDoNothing()
        .returning({ id: users.id });
      if (!row) return false;
      await tx.insert(photos).values({ id: randomUUID(), userId: row.id, data: await drawPhoto(color), createdAt: now() });
      return true;
    });
    if (isNew) created += 1;
  }
  return created;
}

/** The step of the dev build. A failure never stops the deployment, so it has no result. */
export async function runTestUsersStep(deps: {
  env: MigrationEnv;
  connect: (url: string) => { db: Db; close: () => Promise<void> };
  log: (message: string) => void;
}): Promise<void> {
  const { env, connect, log } = deps;
  if (shouldMigrate(env) === "skip") {
    log("Test users skipped");
    return;
  }
  try {
    const url = env.DATABASE_URL_UNPOOLED?.trim();
    if (!url) throw new Error("not set");
    const { db, close } = connect(url);
    try {
      log(`Test users: ${await createTestUsers(db)} created`);
    } finally {
      await close().catch(() => {});
    }
  } catch {
    log("Test users failed"); // never the text of the error
  }
}
