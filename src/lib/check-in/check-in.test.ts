import { describe, it, expect } from "vitest";
import {
  applyDueHandover,
  checkInWithCode,
  closeWindow,
  createCheckIn,
  leave,
  requestCode,
  tapImHere,
  type BreakfastInput,
  type CheckInState,
} from "./check-in";

// Fixture: 2026-12-05 11:00 Europe/Kyiv (EET, UTC+2) = 09:00Z.
const STARTS = new Date("2026-12-05T09:00:00Z");
const at = (hh: number, mm: number, ss = 0, ms = 0) =>
  new Date(STARTS.getTime() + ((hh - 11) * 60 + mm) * 60_000 + ss * 1000 + ms);

const seq = (...values: number[]) => {
  let i = 0;
  return () => {
    if (i >= values.length) throw new Error("random called more than expected");
    return values[i++];
  };
};
const fixtureRandom = () => seq(0.0, 0.0421, 0.9999, 0.5);

function breakfast(overrides: Partial<BreakfastInput> = {}): BreakfastInput {
  return {
    id: "b1",
    startsAt: STARTS,
    status: "planned",
    members: [
      { userId: "u1", status: "confirmed", attendedCount: 5 },
      { userId: "u2", status: "confirmed", attendedCount: 5 },
      { userId: "u3", status: "confirmed", attendedCount: 2 },
      { userId: "u4", status: "confirmed", attendedCount: 0 },
    ],
    ...overrides,
  };
}

// Standard state: holder u1, code "0421"; next code draw is "9999".
function setup(): CheckInState {
  const r = createCheckIn(breakfast(), at(0, 0), fixtureRandom());
  if (!r.ok) throw new Error("setup failed");
  return r.state;
}

function ok<T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r)}`);
  return r as Extract<T, { ok: true }>;
}
function failed<T extends { ok: boolean }>(r: T): Extract<T, { ok: false }> {
  if (r.ok) throw new Error("expected failure");
  return r as Extract<T, { ok: false }>;
}

const member = (s: CheckInState, id: string) => s.members.find((m) => m.userId === id)!;
const status = (s: CheckInState, id: string) => member(s, id).status;

const tap = (s: CheckInState, id: string, t: Date, r = seq()) => tapImHere(s, id, t, r);
const inLine = (s: CheckInState, id: string, t: Date) => ok(tap(s, id, t)).state;
const withCode = (s: CheckInState, id: string, t: Date) =>
  ok(checkInWithCode(s, id, "0421", t)).state;

/** Gives `id` four wrong codes at 11:01, then the 5th at 11:05 → locked until 11:08. */
function lockedAt1105(id = "u3"): CheckInState {
  let s = setup();
  for (let i = 0; i < 4; i++) s = checkInWithCode(s, id, "1111", at(11, 1)).state;
  return checkInWithCode(s, id, "1111", at(11, 5)).state;
}

describe("setup", () => {
  it("AC-03-1: cancelled breakfast fails with BREAKFAST_CANCELLED", () => {
    const r = createCheckIn(breakfast({ status: "cancelled" }), at(0, 0), fixtureRandom());
    expect(r).toEqual({ ok: false, reason: "BREAKFAST_CANCELLED" });
  });

  it("AC-03-2: fewer than 3 confirmed fails with NOT_ENOUGH_CONFIRMED", () => {
    const b = breakfast();
    b.members = b.members.slice(0, 2);
    expect(createCheckIn(b, at(0, 0), fixtureRandom())).toEqual({
      ok: false,
      reason: "NOT_ENOUGH_CONFIRMED",
    });
    const c = breakfast();
    c.members[2].status = "left";
    c.members[3].status = "joined";
    expect(createCheckIn(c, at(0, 0), fixtureRandom()).ok).toBe(false);
  });

  it("AC-03-3: state contains only the confirmed members, holder is one of them", () => {
    const b = breakfast();
    b.members = [
      { userId: "u1", status: "confirmed", attendedCount: 1 },
      { userId: "u2", status: "confirmed", attendedCount: 2 },
      { userId: "u3", status: "confirmed", attendedCount: 3 },
      { userId: "u8", status: "joined", attendedCount: 99 },
      { userId: "u9", status: "left", attendedCount: 99 },
    ];
    const r = ok(createCheckIn(b, at(0, 0), seq(0.1234)));
    expect(r.state.members.map((m) => m.userId)).toEqual(["u1", "u2", "u3"]);
    expect(r.holderUserId).toBe("u3");
    expect(r.state.holderUserId).toBe("u3");
  });

  it("AC-03-4: holder is the member with highest attendedCount", () => {
    const b = breakfast();
    b.members[2].attendedCount = 9;
    const r = ok(createCheckIn(b, at(0, 0), seq(0.4321)));
    expect(r.holderUserId).toBe("u3");
    expect(r.code).toBe("4321"); // no tie → no tie-break draw
  });

  it("AC-03-5: tie for highest attendedCount uses the tie-break rule", () => {
    expect(ok(createCheckIn(breakfast(), at(0, 0), fixtureRandom())).holderUserId).toBe("u1");
    expect(ok(createCheckIn(breakfast(), at(0, 0), seq(0.5, 0.1))).holderUserId).toBe("u2");
    const b = breakfast();
    b.members.reverse(); // sorted by userId, input order must not matter
    expect(ok(createCheckIn(b, at(0, 0), seq(0.5, 0.1))).holderUserId).toBe("u2");
  });

  it("AC-03-6: success generates a 4-digit code with leading zeros", () => {
    expect(ok(createCheckIn(breakfast(), at(0, 0), fixtureRandom())).code).toBe("0421");
    const z = ok(createCheckIn(breakfast(), at(0, 0), seq(0, 0.0042)));
    expect(z.code).toBe("0042");
    expect(z.state.code).toBe("0042");
  });
});

describe("window", () => {
  it("AC-03-7: window is open at 10:50:00 and 11:30:00", () => {
    const s = setup();
    expect(requestCode(s, "u1", at(10, 50, 0)).ok).toBe(true);
    expect(requestCode(s, "u1", at(11, 30, 0)).ok).toBe(true);
  });

  it("AC-03-8: window is closed at 10:49:59 and 11:30:01 (millisecond precision)", () => {
    const s = setup();
    for (const t of [at(10, 49, 59), at(11, 30, 1), at(11, 30, 0, 1)]) {
      expect(failed(requestCode(s, "u1", t)).reason).toBe("WINDOW_CLOSED");
    }
  });

  it.each([
    ["2026-03-29T08:00:00Z"], // 11:00 EEST (UTC+3)
    ["2026-10-25T09:00:00Z"], // 11:00 EET (UTC+2)
  ])("EC-03-4: window is 10:50–11:30 local on DST day %s", (iso) => {
    const start = new Date(iso);
    const r = ok(createCheckIn(breakfast({ startsAt: start }), start, fixtureRandom()));
    const m = (min: number, sec = 0) => new Date(start.getTime() + min * 60_000 + sec * 1000);
    expect(requestCode(r.state, "u1", m(-10)).ok).toBe(true);
    expect(requestCode(r.state, "u1", m(30)).ok).toBe(true);
    expect(requestCode(r.state, "u1", m(-10, -1)).ok).toBe(false);
    expect(requestCode(r.state, "u1", m(30, 1)).ok).toBe(false);
  });
});

describe("seeing the code", () => {
  it("AC-03-9: holder gets the current code", () => {
    expect(ok(requestCode(setup(), "u1", at(11, 0))).code).toBe("0421");
  });

  it("AC-03-10: non-holder gets NOT_HOLDER", () => {
    expect(failed(requestCode(setup(), "u2", at(11, 0))).reason).toBe("NOT_HOLDER");
    expect(failed(requestCode(setup(), "zz", at(11, 0))).reason).toBe("NOT_HOLDER");
  });

  it("AC-03-11: closed window gives WINDOW_CLOSED to anyone", () => {
    for (const id of ["u1", "u2"]) {
      expect(failed(requestCode(setup(), id, at(12, 0))).reason).toBe("WINDOW_CLOSED");
    }
  });
});

describe("checking in", () => {
  it("AC-03-12: holder tapping I'm here becomes arrived when no handover is due", () => {
    const r = ok(tap(setup(), "u1", at(11, 0)));
    expect(status(r.state, "u1")).toBe("arrived");
    expect(r.handover).toBe(false);
  });

  it("AC-03-12a: old holder tapping while a handover is due gets in line, stays confirmed", () => {
    const s = inLine(setup(), "u2", at(11, 10));
    const r = ok(tap(s, "u1", at(11, 16), seq(0.9999)));
    expect(r.state.holderUserId).toBe("u2");
    expect(r.state.code).toBe("9999");
    expect(status(r.state, "u1")).toBe("confirmed");
    expect(member(r.state, "u1").hereAt).toEqual(at(11, 16));
  });

  it("AC-03-13: confirmed member entering the current code becomes arrived", () => {
    expect(status(withCode(setup(), "u2", at(11, 0)), "u2")).toBe("arrived");
  });

  it("AC-03-14: current code is accepted any time in the window until handover", () => {
    for (const t of [at(10, 50), at(11, 14, 59), at(11, 30)]) {
      expect(checkInWithCode(setup(), "u3", "0421", t).ok).toBe(true);
    }
  });

  it("AC-03-15: wrong 4-digit code fails with WRONG_CODE and failedAttempts +1", () => {
    const s = setup();
    const r = failed(checkInWithCode(s, "u2", "1234", at(11, 0)));
    expect(r.reason).toBe("WRONG_CODE");
    expect(member(r.state, "u2").failedAttempts).toBe(1);
    expect(member(s, "u2").failedAttempts).toBe(0); // input not mutated
    expect(member(r.state, "u3").failedAttempts).toBe(0);
  });

  it("AC-03-16: malformed input fails with INVALID_FORMAT, attempts unchanged", () => {
    const s = setup();
    for (const input of ["", "42", "042", "04210", " 421", "0421 ", "04 1", "abcd", "٠٤٢١"]) {
      const r = failed(checkInWithCode(s, "u2", input, at(11, 0)));
      expect(r.reason).toBe("INVALID_FORMAT");
      expect(r.state).toBe(s);
    }
  });

  it("AC-03-17: 5th wrong code at 11:05:00 fails with WRONG_CODE and locks until 11:08:00", () => {
    let s = setup();
    for (let i = 0; i < 4; i++) s = checkInWithCode(s, "u3", "1111", at(11, 1)).state;
    expect(member(s, "u3").failedAttempts).toBe(4);
    expect(member(s, "u3").lockedUntil).toBeNull();
    const r = failed(checkInWithCode(s, "u3", "1111", at(11, 5)));
    expect(r.reason).toBe("WRONG_CODE");
    expect(member(r.state, "u3").failedAttempts).toBe(5);
    expect(member(r.state, "u3").lockedUntil).toEqual(at(11, 8));
  });

  it("AC-03-17a: while locked, any input fails with LOCKED and nothing changes", () => {
    const s = lockedAt1105();
    for (const input of ["0421", "1111", "x", ""]) {
      const r = failed(checkInWithCode(s, "u3", input, at(11, 7, 59)));
      expect(r.reason).toBe("LOCKED");
      expect(r.state).toBe(s);
    }
  });

  it("AC-03-17b: at lockedUntil attempts reset and the code is checked as usual", () => {
    const s = lockedAt1105();
    const wrong = failed(checkInWithCode(s, "u3", "1111", at(11, 8)));
    expect(wrong.reason).toBe("WRONG_CODE");
    expect(member(wrong.state, "u3").failedAttempts).toBe(1);
    expect(member(wrong.state, "u3").lockedUntil).toBeNull();
    const good = ok(checkInWithCode(s, "u3", "0421", at(11, 8)));
    expect(status(good.state, "u3")).toBe("arrived");
    expect(member(good.state, "u3").failedAttempts).toBe(0);
    expect(member(good.state, "u3").lockedUntil).toBeNull();
    const bad = failed(checkInWithCode(s, "u3", "42", at(11, 9)));
    expect(bad.reason).toBe("INVALID_FORMAT");
    expect(bad.state).toBe(s);
  });

  it("AC-03-17c: a locked member can still tap I'm here; the lock is unchanged", () => {
    const r = ok(tap(lockedAt1105(), "u3", at(11, 6)));
    expect(member(r.state, "u3").hereAt).toEqual(at(11, 6));
    expect(member(r.state, "u3").lockedUntil).toEqual(at(11, 8));
  });

  it("AC-03-18: left or unknown member gets NOT_CONFIRMED", () => {
    const left = ok(leave(setup(), "u3", at(10, 0), seq())).state;
    expect(failed(checkInWithCode(left, "u3", "0421", at(11, 0))).reason).toBe("NOT_CONFIRMED");
    expect(failed(checkInWithCode(setup(), "zz", "0421", at(11, 0))).reason).toBe("NOT_CONFIRMED");
    expect(failed(tap(left, "u3", at(11, 0))).reason).toBe("NOT_CONFIRMED");
  });

  it("AC-03-19: arrived member checking in again gets ALREADY_ARRIVED", () => {
    const s = withCode(setup(), "u2", at(11, 0));
    expect(failed(checkInWithCode(s, "u2", "0421", at(11, 1))).reason).toBe("ALREADY_ARRIVED");
    expect(failed(tap(s, "u2", at(11, 20), seq(0.9999))).reason).toBe("ALREADY_ARRIVED");
  });

  it("AC-03-20: closed window gives WINDOW_CLOSED when checking in", () => {
    expect(failed(checkInWithCode(setup(), "u2", "0421", at(10, 49, 59))).reason).toBe(
      "WINDOW_CLOSED",
    );
    expect(failed(tap(setup(), "u1", at(11, 30, 1))).reason).toBe("WINDOW_CLOSED");
  });
});

describe("saying I'm here", () => {
  it("AC-03-37: non-holder tap sets hereAt and stays confirmed", () => {
    const r = ok(tap(setup(), "u3", at(11, 2)));
    expect(member(r.state, "u3").hereAt).toEqual(at(11, 2));
    expect(status(r.state, "u3")).toBe("confirmed");
    expect(r.state.holderUserId).toBe("u1");
  });

  it("AC-03-38: tapping again succeeds and hereAt keeps its first value", () => {
    const s = inLine(setup(), "u3", at(11, 2));
    const r = ok(tap(s, "u3", at(11, 4)));
    expect(member(r.state, "u3").hereAt).toEqual(at(11, 2));
  });

  it("AC-03-39: becoming arrived sets hereAt to now when it was null", () => {
    const byCode = withCode(setup(), "u2", at(11, 3));
    expect(member(byCode, "u2").hereAt).toEqual(at(11, 3));
    const byTap = ok(tap(setup(), "u1", at(11, 4))).state;
    expect(member(byTap, "u1").hereAt).toEqual(at(11, 4));
    // an existing hereAt is kept
    const s = inLine(setup(), "u2", at(11, 1));
    expect(member(withCode(s, "u2", at(11, 3)), "u2").hereAt).toEqual(at(11, 1));
  });
});

describe("leaving", () => {
  it("AC-03-21: confirmed member leaving before 11:00:00 becomes left", () => {
    expect(status(ok(leave(setup(), "u3", at(10, 59, 59), seq())).state, "u3")).toBe("left");
    expect(status(ok(leave(setup(), "u3", at(10, 0), seq())).state, "u3")).toBe("left");
  });

  it("AC-03-21a: leaving at or after 11:00:00 fails with ALREADY_STARTED", () => {
    for (const id of ["u1", "u3", "zz"]) {
      const s = setup();
      const r = failed(leave(s, id, at(11, 0), seq()));
      expect(r.reason).toBe("ALREADY_STARTED");
      expect(r.state).toBe(s);
    }
    const arrived = withCode(setup(), "u2", at(10, 55));
    expect(failed(leave(arrived, "u2", at(11, 5), seq())).reason).toBe("ALREADY_STARTED");
  });

  it("AC-03-22: arrived member leaving before the start fails with CANNOT_LEAVE_AFTER_ARRIVAL", () => {
    const s = withCode(setup(), "u2", at(10, 55));
    expect(failed(leave(s, "u2", at(10, 58), seq())).reason).toBe("CANNOT_LEAVE_AFTER_ARRIVAL");
  });

  it("AC-03-23: holder leaving re-chooses by ranking, code unchanged", () => {
    const s = setup();
    for (const t of [at(10, 0), at(10, 55)]) {
      const r = ok(leave(s, "u1", t, seq(0.9))); // only u2 at the top → no draw
      expect(r.state.holderUserId).toBe("u2");
      expect(r.state.code).toBe("0421");
      expect(r.state.createdAt).toEqual(s.createdAt);
    }
  });

  it("AC-03-23: re-choice among tied members uses the tie-break draw", () => {
    const b = breakfast();
    b.members[2].attendedCount = 5; // u1, u2, u3 tied
    const s = ok(createCheckIn(b, at(0, 0), seq(0, 0.0421))).state; // holder u1
    const r = ok(leave(s, "u1", at(10, 55), seq(0.99))); // u2, u3 tied → index 1
    expect(r.state.holderUserId).toBe("u3");
  });

  it("AC-03-23: an arrived member can be chosen as the new holder", () => {
    const s = withCode(setup(), "u3", at(10, 55));
    const b = breakfast();
    b.members[1].attendedCount = 1;
    const s2 = ok(createCheckIn(b, at(0, 0), seq(0.0421))).state; // holder u1
    const arrived = withCode(s2, "u3", at(10, 55)); // u3 attended 2, top after u1 leaves
    const r = ok(leave(arrived, "u1", at(10, 56), seq()));
    expect(r.state.holderUserId).toBe("u3");
    expect(s.holderUserId).toBe("u1");
  });

  it("AC-03-24: new holder who is confirmed and in line becomes arrived", () => {
    const s = inLine(setup(), "u2", at(10, 55));
    const r = ok(leave(s, "u1", at(10, 58), seq()));
    expect(r.state.holderUserId).toBe("u2");
    expect(status(r.state, "u2")).toBe("arrived");
    // not in line → stays confirmed
    const q = ok(leave(setup(), "u1", at(10, 58), seq()));
    expect(status(q.state, "u2")).toBe("confirmed");
  });

  it("AC-03-24a: holder leaving with nobody left makes holderUserId null", () => {
    const b = breakfast();
    b.members = b.members.slice(0, 3);
    let s = ok(createCheckIn(b, at(0, 0), seq(0, 0.0421))).state; // holder u1
    s = ok(leave(s, "u2", at(10, 0), seq())).state;
    s = ok(leave(s, "u3", at(10, 0), seq())).state;
    const r = ok(leave(s, "u1", at(10, 0), seq()));
    expect(r.state.holderUserId).toBeNull();
    expect(failed(requestCode(r.state, "u1", at(11, 0))).reason).toBe("NOT_HOLDER");
  });
});

describe("handover", () => {
  it("AC-03-25: due only 11:15:00–11:30:00 with the holder not arrived and someone in line", () => {
    const s = inLine(setup(), "u2", at(11, 10));
    expect(applyDueHandover(s, at(11, 14, 59), seq())).toBe(s);
    for (const t of [at(11, 15), at(11, 30)]) {
      expect(applyDueHandover(s, t, seq(0.9999)).holderUserId).toBe("u2");
    }
    expect(applyDueHandover(s, at(11, 30, 1), seq())).toBe(s);
    // holder arrived → not due
    const arrivedHolder = ok(tap(s, "u1", at(11, 12))).state;
    expect(applyDueHandover(arrivedHolder, at(11, 20), seq())).toBe(arrivedHolder);
    // nobody in line → not due
    expect(applyDueHandover(setup(), at(11, 20), seq())).toEqual(setup());
    // a left member never counts
    const tapped = inLine(setup(), "u2", at(10, 52));
    const left = ok(leave(tapped, "u2", at(10, 58), seq())).state;
    expect(applyDueHandover(left, at(11, 20), seq())).toBe(left);
  });

  it("AC-03-25: being in line is judged when the function runs", () => {
    const s = inLine(setup(), "u2", at(10, 52));
    const left = ok(leave(s, "u2", at(10, 58), seq())).state;
    const nobody = applyDueHandover(left, at(11, 16), seq());
    expect(nobody.handoverDone).toBe(false);
    expect(nobody.holderUserId).toBe("u1");
  });

  it("AC-03-25a: earliest hereAt becomes holder and arrived; same time → lowest userId", () => {
    let s = inLine(setup(), "u4", at(11, 10));
    s = inLine(s, "u3", at(11, 12));
    const r = applyDueHandover(s, at(11, 16), seq(0.9999));
    expect(r.holderUserId).toBe("u4");
    expect(status(r, "u4")).toBe("arrived");

    let t = inLine(setup(), "u3", at(11, 12));
    t = inLine(t, "u2", at(11, 12));
    expect(applyDueHandover(t, at(11, 16), seq(0.9999)).holderUserId).toBe("u2");
  });

  it("AC-03-25a: an arrived member in line can be the first in line", () => {
    const s = withCode(setup(), "u3", at(11, 5));
    const r = applyDueHandover(s, at(11, 16), seq(0.9999));
    expect(r.holderUserId).toBe("u3");
  });

  it("AC-03-26: handover generates a new code and revokes the old one", () => {
    const s = inLine(setup(), "u3", at(11, 10));
    const r = applyDueHandover(s, at(11, 16), seq(0.9999));
    expect(r.code).toBe("9999");
    expect(r.revokedCodes).toEqual([{ code: "0421", revokedAt: at(11, 16) }]);
    expect(r.createdAt).toEqual(at(11, 16));
    expect(r.handoverDone).toBe(true);
  });

  it("AC-03-26: new code redraws when it collides with the current code", () => {
    const s = inLine(setup(), "u3", at(11, 10));
    expect(applyDueHandover(s, at(11, 16), seq(0.0421, 0.0421, 0.77775)).code).toBe("7777");
  });

  it("AC-03-27: entering a revoked code fails with WRONG_CODE", () => {
    const h = applyDueHandover(inLine(setup(), "u3", at(11, 10)), at(11, 16), seq(0.9999));
    expect(failed(checkInWithCode(h, "u2", "0421", at(11, 17))).reason).toBe("WRONG_CODE");
  });

  it("AC-03-28: handover resets every member's failedAttempts and lockedUntil", () => {
    let s = lockedAt1105("u3");
    s = checkInWithCode(s, "u2", "1111", at(11, 6)).state;
    s = inLine(s, "u4", at(11, 10));
    const h = applyDueHandover(s, at(11, 16), seq(0.9999));
    expect(h.members.every((m) => m.failedAttempts === 0 && m.lockedUntil === null)).toBe(true);
  });

  it("AC-03-29: when no handover is due, applyDueHandover returns the state unchanged", () => {
    const s = setup();
    expect(applyDueHandover(s, at(11, 20), seq())).toBe(s);
    const early = inLine(setup(), "u2", at(11, 10));
    expect(applyDueHandover(early, at(11, 14, 59), seq())).toBe(early);
  });

  it("AC-03-30: holder not arrived and nobody in line → tap at 11:16 hands over in that call", () => {
    const r = ok(tap(setup(), "u3", at(11, 16), seq(0.9999)));
    expect(r.handover).toBe(true);
    expect(r.state.holderUserId).toBe("u3");
    expect(status(r.state, "u3")).toBe("arrived");
    expect(r.state.code).toBe("9999");
  });

  it("AC-03-30: holder tapping at 11:20 with nobody in line stays holder and arrives (EC-03-8)", () => {
    const r = ok(tap(setup(), "u1", at(11, 20)));
    expect(r.handover).toBe(false);
    expect(r.state.holderUserId).toBe("u1");
    expect(status(r.state, "u1")).toBe("arrived");
  });

  it("AC-03-30a: a due handover happens first; the tapper who becomes holder succeeds", () => {
    const s = inLine(setup(), "u2", at(11, 10));
    const r = ok(tap(s, "u2", at(11, 16), seq(0.9999)));
    expect(r.state.holderUserId).toBe("u2");
    expect(status(r.state, "u2")).toBe("arrived");
    // another member's tap is applied to the new state
    const other = ok(tap(s, "u3", at(11, 16), seq(0.9999)));
    expect(other.state.holderUserId).toBe("u2");
    expect(member(other.state, "u3").hereAt).toEqual(at(11, 16));
    expect(status(other.state, "u3")).toBe("confirmed");
  });

  it("AC-03-30b: failed tap keeps the due handover (NOT_CONFIRMED, ALREADY_ARRIVED)", () => {
    const s = inLine(setup(), "u2", at(11, 10));
    const unknown = failed(tap(s, "zz", at(11, 16), seq(0.9999)));
    expect(unknown.reason).toBe("NOT_CONFIRMED");
    expect(unknown.state.holderUserId).toBe("u2");
    expect(unknown.state.handoverDone).toBe(true);

    const arrivedLater = withCode(s, "u3", at(11, 12));
    const already = failed(tap(arrivedLater, "u3", at(11, 16), seq(0.9999)));
    expect(already.reason).toBe("ALREADY_ARRIVED");
    expect(already.state.handoverDone).toBe(true);
  });

  it("AC-03-30b: already arrived member gets ALREADY_ARRIVED even if the code passes to them", () => {
    const s = withCode(setup(), "u3", at(11, 12)); // arrived, in line, holder u1 absent
    const r = failed(tap(s, "u3", at(11, 16), seq(0.9999)));
    expect(r.reason).toBe("ALREADY_ARRIVED");
    expect(r.state.holderUserId).toBe("u3");
    expect(r.state.code).toBe("9999");
  });

  it("AC-03-30b: WINDOW_CLOSED changes nothing", () => {
    const s = inLine(setup(), "u2", at(11, 10));
    const r = failed(tap(s, "u3", at(11, 30, 1), seq()));
    expect(r.reason).toBe("WINDOW_CLOSED");
    expect(r.state).toBe(s);
  });

  it("AC-03-31: after a handover, applyDueHandover at 11:20 returns the state unchanged", () => {
    let s = inLine(setup(), "u3", at(11, 10));
    s = inLine(s, "u4", at(11, 11));
    const h = applyDueHandover(s, at(11, 16), seq(0.9999));
    expect(h.holderUserId).toBe("u3");
    expect(applyDueHandover(h, at(11, 20), seq())).toBe(h);
  });

  it("AC-03-32: original holder checks in with the new code after a handover", () => {
    const h = applyDueHandover(inLine(setup(), "u3", at(11, 10)), at(11, 16), seq(0.9999));
    const old = failed(checkInWithCode(h, "u1", "0421", at(11, 18)));
    expect(old.reason).toBe("WRONG_CODE");
    expect(status(ok(checkInWithCode(old.state, "u1", "9999", at(11, 19))).state, "u1")).toBe(
      "arrived",
    );
  });
});

describe("result", () => {
  function closedState() {
    let s = setup();
    s = withCode(s, "u2", at(11, 0));
    s = withCode(s, "u3", at(11, 0));
    return ok(leave(s, "u4", at(10, 55), seq(0.9999))).state; // u1 not arrived, u4 left
  }

  it("AC-03-33: closeWindow reports arrived or no-show with cause", () => {
    const r = ok(closeWindow(closedState(), at(11, 30, 1), seq(0.9999)));
    expect(r.members).toEqual([
      { userId: "u1", result: "no-show", cause: "not arrived" },
      { userId: "u2", result: "arrived" },
      { userId: "u3", result: "arrived" },
      { userId: "u4", result: "no-show", cause: "left" },
    ]);
  });

  it("AC-03-33a: closeWindow at 11:30:00 or earlier fails with WINDOW_OPEN", () => {
    for (const t of [at(11, 30, 0), at(11, 0), at(10, 0)]) {
      expect(failed(closeWindow(closedState(), t, seq(0.9999))).reason).toBe("WINDOW_OPEN");
    }
  });

  it("AC-03-33b: closeWindow applies a due handover as of 11:30:00 and changes nothing else", () => {
    const s = inLine(setup(), "u2", at(11, 10));
    const r = ok(closeWindow(s, at(11, 30, 1), seq(0.9999)));
    expect(r.members.find((m) => m.userId === "u2")).toEqual({ userId: "u2", result: "arrived" });
    expect(r.state.holderUserId).toBe("u2");
    expect(r.state.revokedCodes).toEqual([{ code: "0421", revokedAt: at(11, 30) }]);
    expect(status(r.state, "u1")).toBe("confirmed"); // not marked no-show in the state
    expect(status(r.state, "u3")).toBe("confirmed");
  });

  it("AC-03-34: 3 or more arrived → held", () => {
    const s = withCode(closedState(), "u1", at(11, 10));
    expect(ok(closeWindow(s, at(11, 31), seq(0.9999))).breakfast).toBe("held");
  });

  it("AC-03-35: fewer than 3 arrived → not held", () => {
    expect(ok(closeWindow(closedState(), at(11, 31), seq(0.9999))).breakfast).toBe("not held");
  });

  it("AC-03-36: closeWindow does not check group composition", () => {
    // The module has no gender data; 3 arrived → held regardless of who they are.
    let s = setup();
    for (const id of ["u1", "u2", "u3"]) s = withCode(s, id, at(11, 0));
    expect(ok(closeWindow(s, at(12, 0), seq())).breakfast).toBe("held");
  });
});

describe("edge cases", () => {
  it("EC-03-1: everyone a first-timer → tie-break among all confirmed", () => {
    const b = breakfast();
    b.members.forEach((m) => (m.attendedCount = 0));
    const r = ok(createCheckIn(b, at(0, 0), seq(0.99, 0.1234)));
    expect(r.holderUserId).toBe("u4"); // floor(0.99 × 4) = 3
    expect(r.code).toBe("1234");
  });

  it("EC-03-2: no holder and no tap → everyone without check-in is not arrived", () => {
    const r = ok(closeWindow(setup(), at(11, 31), seq()));
    expect(r.members.every((m) => m.result === "no-show")).toBe(true);
    expect(r.breakfast).toBe("not held");
  });

  it("EC-03-3: code with spaces or missing leading zeros → INVALID_FORMAT", () => {
    const s = ok(createCheckIn(breakfast(), at(0, 0), seq(0, 0.0042))).state;
    for (const input of ["42", " 0042", "0 042"]) {
      expect(failed(checkInWithCode(s, "u2", input, at(11, 0))).reason).toBe("INVALID_FORMAT");
    }
    expect(checkInWithCode(s, "u2", "0042", at(11, 0)).ok).toBe(true);
  });

  it("EC-03-6: member whose lock ends after 11:30 cannot check in any more", () => {
    let s = setup();
    for (let i = 0; i < 4; i++) s = checkInWithCode(s, "u2", "1111", at(11, 1)).state;
    s = checkInWithCode(s, "u2", "1111", at(11, 29)).state; // locked until 11:32
    expect(failed(checkInWithCode(s, "u2", "0421", at(11, 30))).reason).toBe("LOCKED");
    expect(failed(checkInWithCode(s, "u2", "0421", at(11, 32))).reason).toBe("WINDOW_CLOSED");
    const r = ok(closeWindow(s, at(11, 32), seq()));
    expect(r.members.find((m) => m.userId === "u2")).toEqual({
      userId: "u2",
      result: "no-show",
      cause: "not arrived",
    });
  });

  it("EC-03-7: holder at the table who never taps → code passes to first in line", () => {
    const s = inLine(setup(), "u2", at(11, 5));
    const r = applyDueHandover(s, at(11, 15), seq(0.9999));
    expect(r.holderUserId).toBe("u2");
    expect(failed(checkInWithCode(r, "u1", "0421", at(11, 16))).reason).toBe("WRONG_CODE");
    expect(checkInWithCode(r, "u1", "9999", at(11, 17)).ok).toBe(true);
  });

  it("failure returns the input state unchanged (3.1)", () => {
    const s = setup();
    expect(failed(tap(s, "zz", at(11, 0))).state).toBe(s);
  });
});
