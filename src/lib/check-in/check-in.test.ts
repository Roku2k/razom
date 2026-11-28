import { describe, it, expect } from "vitest";
import {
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
const at = (hh: number, mm: number, ss = 0) =>
  new Date(STARTS.getTime() + ((hh - 11) * 60 + mm) * 60_000 + ss * 1000);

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
const status = (s: CheckInState, id: string) =>
  s.members.find((m) => m.userId === id)?.status;
const attempts = (s: CheckInState, id: string) =>
  s.members.find((m) => m.userId === id)?.failedAttempts;

function lock(state: CheckInState, id: string): CheckInState {
  let s = state;
  for (let i = 0; i < 5; i++) {
    const r = checkInWithCode(s, id, "1111", at(11, 1));
    s = r.state;
  }
  return s;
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
    // non-confirmed members do not count
    const c = breakfast();
    c.members[2].status = "left";
    c.members[3].status = "joined";
    expect(createCheckIn(c, at(0, 0), fixtureRandom()).ok).toBe(false);
  });

  it("AC-03-3: holder is chosen from confirmed members only", () => {
    const b = breakfast();
    b.members.push({ userId: "u0", status: "left", attendedCount: 99 });
    b.members.push({ userId: "u9", status: "joined", attendedCount: 99 });
    const r = createCheckIn(b, at(0, 0), fixtureRandom());
    expect(r.ok && r.holderUserId).toBe("u1");
    expect(r.ok && r.state.members.map((m) => m.userId)).toEqual(["u1", "u2", "u3", "u4"]);
  });

  it("AC-03-4: holder is the member with highest attendedCount", () => {
    const b = breakfast();
    b.members[2].attendedCount = 9;
    const r = createCheckIn(b, at(0, 0), seq(0.4321));
    expect(r.ok && r.holderUserId).toBe("u3");
    expect(r.ok && r.code).toBe("4321"); // no tie → no tie-break draw
  });

  it("AC-03-5: tie for highest attendedCount uses the tie-break rule", () => {
    const first = createCheckIn(breakfast(), at(0, 0), fixtureRandom());
    expect(first.ok && first.holderUserId).toBe("u1"); // 0.0 → index 0
    const second = createCheckIn(breakfast(), at(0, 0), seq(0.5, 0.1));
    expect(second.ok && second.holderUserId).toBe("u2"); // 0.5 × 2 → index 1
    // input order must not matter: sorted by userId ascending
    const b = breakfast();
    b.members.reverse();
    const third = createCheckIn(b, at(0, 0), seq(0.5, 0.1));
    expect(third.ok && third.holderUserId).toBe("u2");
  });

  it("AC-03-6: success generates a 4-digit code with leading zeros", () => {
    const r = createCheckIn(breakfast(), at(0, 0), fixtureRandom());
    expect(r.ok && r.code).toBe("0421");
    const z = createCheckIn(breakfast(), at(0, 0), seq(0, 0.0042));
    expect(z.ok && z.code).toBe("0042");
    expect(z.ok && z.state.code).toBe("0042");
  });
});

describe("window", () => {
  it("AC-03-7: window is open at 10:50:00 and 11:30:00", () => {
    const s = setup();
    expect(requestCode(s, "u1", at(10, 50, 0)).ok).toBe(true);
    expect(requestCode(s, "u1", at(11, 30, 0)).ok).toBe(true);
  });

  it("AC-03-8: window is closed at 10:49:59 and 11:30:01", () => {
    const s = setup();
    for (const t of [at(10, 49, 59), at(11, 30, 1)]) {
      const r = requestCode(s, "u1", t);
      expect(r.ok === false && r.reason).toBe("WINDOW_CLOSED");
    }
  });

  it.each([
    ["2026-03-29T08:00:00Z"], // 11:00 EEST (UTC+3)
    ["2026-10-25T09:00:00Z"], // 11:00 EET (UTC+2)
  ])("EC-03-4: window is 10:50–11:30 local on DST day %s", (iso) => {
    const start = new Date(iso);
    const r = createCheckIn(breakfast({ startsAt: start }), start, fixtureRandom());
    if (!r.ok) throw new Error("setup");
    const m = (min: number, sec = 0) => new Date(start.getTime() + min * 60_000 + sec * 1000);
    expect(requestCode(r.state, "u1", m(-10)).ok).toBe(true);
    expect(requestCode(r.state, "u1", m(30)).ok).toBe(true);
    expect(requestCode(r.state, "u1", m(-10, -1)).ok).toBe(false);
    expect(requestCode(r.state, "u1", m(30, 1)).ok).toBe(false);
  });
});

describe("seeing the code", () => {
  it("AC-03-9: holder gets the current code", () => {
    const r = requestCode(setup(), "u1", at(11, 0));
    expect(r.ok && r.code).toBe("0421");
  });

  it("AC-03-10: non-holder gets NOT_HOLDER", () => {
    const r = requestCode(setup(), "u2", at(11, 0));
    expect(r.ok === false && r.reason).toBe("NOT_HOLDER");
    const unknown = requestCode(setup(), "zz", at(11, 0));
    expect(unknown.ok === false && unknown.reason).toBe("NOT_HOLDER");
  });

  it("AC-03-11: closed window gives WINDOW_CLOSED to anyone", () => {
    for (const id of ["u1", "u2"]) {
      const r = requestCode(setup(), id, at(12, 0));
      expect(r.ok === false && r.reason).toBe("WINDOW_CLOSED");
    }
  });
});

describe("checking in", () => {
  it("AC-03-12: holder tapping I'm here becomes arrived", () => {
    const r = tapImHere(setup(), "u1", at(11, 0), seq());
    expect(r.ok && status(r.state, "u1")).toBe("arrived");
    expect(r.ok && r.handover).toBe(false);
  });

  it("AC-03-13: confirmed member entering the current code becomes arrived", () => {
    const r = checkInWithCode(setup(), "u2", "0421", at(11, 0));
    expect(r.ok && status(r.state, "u2")).toBe("arrived");
  });

  it("AC-03-14: current code is accepted any time in the window until handover", () => {
    for (const t of [at(10, 50), at(11, 14, 59), at(11, 30)]) {
      expect(checkInWithCode(setup(), "u3", "0421", t).ok).toBe(true);
    }
  });

  it("AC-03-15: wrong 4-digit code fails with WRONG_CODE and failedAttempts +1", () => {
    const s = setup();
    const r = checkInWithCode(s, "u2", "1234", at(11, 0));
    expect(r.ok === false && r.reason).toBe("WRONG_CODE");
    expect(attempts(r.state, "u2")).toBe(1);
    expect(attempts(s, "u2")).toBe(0); // input not mutated
    expect(attempts(r.state, "u3")).toBe(0);
  });

  it("AC-03-16: malformed input fails with INVALID_FORMAT, attempts unchanged", () => {
    const s = setup();
    for (const input of ["", "42", "042", "04210", " 421", "0421 ", "04 1", "abcd", "٠٤٢١"]) {
      const r = checkInWithCode(s, "u2", input, at(11, 0));
      expect(r.ok === false && r.reason).toBe("INVALID_FORMAT");
      expect(r.state).toBe(s);
    }
  });

  it("AC-03-17: member with 5 failedAttempts is LOCKED for input and tap", () => {
    const s = lock(setup(), "u2");
    expect(attempts(s, "u2")).toBe(5);
    const byCode = checkInWithCode(s, "u2", "0421", at(11, 2));
    expect(byCode.ok === false && byCode.reason).toBe("LOCKED");
    const byBadFormat = checkInWithCode(s, "u2", "x", at(11, 2));
    expect(byBadFormat.ok === false && byBadFormat.reason).toBe("LOCKED");
    const byTap = tapImHere(s, "u2", at(11, 20), seq(0.1));
    expect(byTap.ok === false && byTap.reason).toBe("LOCKED");
  });

  it("AC-03-18: left or unknown member gets NOT_CONFIRMED", () => {
    const left = leave(setup(), "u3", at(10, 0), seq());
    if (!left.ok) throw new Error("setup");
    const a = checkInWithCode(left.state, "u3", "0421", at(11, 0));
    expect(a.ok === false && a.reason).toBe("NOT_CONFIRMED");
    const b = checkInWithCode(setup(), "zz", "0421", at(11, 0));
    expect(b.ok === false && b.reason).toBe("NOT_CONFIRMED");
    const c = tapImHere(left.state, "u3", at(11, 0), seq());
    expect(c.ok === false && c.reason).toBe("NOT_CONFIRMED");
  });

  it("AC-03-19: arrived member checking in again gets ALREADY_ARRIVED", () => {
    const first = checkInWithCode(setup(), "u2", "0421", at(11, 0));
    if (!first.ok) throw new Error("setup");
    const again = checkInWithCode(first.state, "u2", "0421", at(11, 1));
    expect(again.ok === false && again.reason).toBe("ALREADY_ARRIVED");
    const tap = tapImHere(first.state, "u2", at(11, 20), seq());
    expect(tap.ok === false && tap.reason).toBe("ALREADY_ARRIVED");
  });

  it("AC-03-20: closed window gives WINDOW_CLOSED when checking in", () => {
    const a = checkInWithCode(setup(), "u2", "0421", at(10, 49, 59));
    expect(a.ok === false && a.reason).toBe("WINDOW_CLOSED");
    const b = tapImHere(setup(), "u1", at(11, 30, 1), seq());
    expect(b.ok === false && b.reason).toBe("WINDOW_CLOSED");
  });
});

describe("leaving", () => {
  it("AC-03-21: confirmed member leaving becomes left", () => {
    const r = leave(setup(), "u3", at(11, 0), seq());
    expect(r.ok && status(r.state, "u3")).toBe("left");
  });

  it("AC-03-22: arrived member leaving fails with CANNOT_LEAVE_AFTER_ARRIVAL", () => {
    const a = checkInWithCode(setup(), "u2", "0421", at(11, 0));
    if (!a.ok) throw new Error("setup");
    const r = leave(a.state, "u2", at(11, 5), seq());
    expect(r.ok === false && r.reason).toBe("CANNOT_LEAVE_AFTER_ARRIVAL");
  });

  it("AC-03-23: holder leaving before the window re-chooses holder, code unchanged", () => {
    const s = setup();
    const r = leave(s, "u1", at(10, 0), seq(0.9)); // only u2 left at top → no draw
    expect(r.ok && r.state.holderUserId).toBe("u2");
    expect(r.ok && r.state.code).toBe("0421");
    expect(r.ok && r.state.createdAt).toEqual(s.createdAt);
  });

  it("AC-03-24: holder leaving during the window sets holder to null", () => {
    const r = leave(setup(), "u1", at(11, 0), seq());
    if (!r.ok) throw new Error("setup");
    expect(r.state.holderUserId).toBeNull();
    for (const id of ["u1", "u2", "u3"]) {
      const q = requestCode(r.state, id, at(11, 1));
      expect(q.ok === false && q.reason).toBe("NOT_HOLDER");
    }
  });

  it("AC-03-24a: with null holder the code is accepted and handover is possible before 11:15", () => {
    const left = leave(setup(), "u1", at(11, 0), seq());
    if (!left.ok) throw new Error("setup");
    expect(checkInWithCode(left.state, "u2", "0421", at(11, 2)).ok).toBe(true);
    const h = tapImHere(left.state, "u3", at(11, 2), seq(0.9999));
    expect(h.ok && h.handover).toBe(true);
    expect(h.ok && h.state.holderUserId).toBe("u3");
  });
});

describe("handover", () => {
  it("AC-03-25: non-holder taps I'm here at 11:15–11:30 → becomes holder and arrived", () => {
    for (const t of [at(11, 15), at(11, 30)]) {
      const r = tapImHere(setup(), "u3", t, seq(0.9999));
      expect(r.ok && r.state.holderUserId).toBe("u3");
      expect(r.ok && status(r.state, "u3")).toBe("arrived");
      expect(r.ok && r.handover).toBe(true);
    }
  });

  it("AC-03-26: handover generates a new code and revokes the old one", () => {
    const r = tapImHere(setup(), "u3", at(11, 16), seq(0.9999));
    if (!r.ok) throw new Error("setup");
    expect(r.state.code).toBe("9999");
    expect(r.state.revokedCodes).toEqual([{ code: "0421", revokedAt: at(11, 16) }]);
    expect(r.state.createdAt).toEqual(at(11, 16));
    expect(r.state.handoverDone).toBe(true);
  });

  it("AC-03-26: new code redraws when it collides with the current code", () => {
    const r = tapImHere(setup(), "u3", at(11, 16), seq(0.0421, 0.0421, 0.77775));
    expect(r.ok && r.state.code).toBe("7777");
  });

  it("AC-03-27: entering a revoked code fails with WRONG_CODE", () => {
    const h = tapImHere(setup(), "u3", at(11, 16), seq(0.9999));
    if (!h.ok) throw new Error("setup");
    const r = checkInWithCode(h.state, "u2", "0421", at(11, 17));
    expect(r.ok === false && r.reason).toBe("WRONG_CODE");
  });

  it("AC-03-28: handover resets every member's failedAttempts to 0", () => {
    let s = checkInWithCode(setup(), "u2", "1111", at(11, 1)).state;
    s = checkInWithCode(s, "u4", "1111", at(11, 1)).state;
    const h = tapImHere(s, "u3", at(11, 16), seq(0.9999));
    if (!h.ok) throw new Error("setup");
    expect(h.state.members.every((m) => m.failedAttempts === 0)).toBe(true);
  });

  it("AC-03-29: before 11:15 with a holder, non-holder tap gives CODE_REQUIRED", () => {
    const r = tapImHere(setup(), "u3", at(11, 14, 59), seq());
    expect(r.ok === false && r.reason).toBe("CODE_REQUIRED");
  });

  it("AC-03-30: holder already arrived → non-holder tap gives CODE_REQUIRED", () => {
    const a = tapImHere(setup(), "u1", at(11, 0), seq());
    if (!a.ok) throw new Error("setup");
    const r = tapImHere(a.state, "u3", at(11, 20), seq());
    expect(r.ok === false && r.reason).toBe("CODE_REQUIRED");
  });

  it("AC-03-31: after a handover, another non-holder tap gives CODE_REQUIRED", () => {
    const h = tapImHere(setup(), "u3", at(11, 16), seq(0.9999));
    if (!h.ok) throw new Error("setup");
    // u3 (new holder) has arrived, so this also covers the arrived-holder case
    const r = tapImHere(h.state, "u4", at(11, 17), seq());
    expect(r.ok === false && r.reason).toBe("CODE_REQUIRED");
  });

  it("AC-03-32: original holder checks in with the new code after a handover", () => {
    const h = tapImHere(setup(), "u3", at(11, 16), seq(0.9999));
    if (!h.ok) throw new Error("setup");
    const old = checkInWithCode(h.state, "u1", "0421", at(11, 18));
    expect(old.ok === false && old.reason).toBe("WRONG_CODE");
    const r = checkInWithCode(old.state, "u1", "9999", at(11, 19));
    expect(r.ok && status(r.state, "u1")).toBe("arrived");
  });
});

describe("result", () => {
  function closedState() {
    let s = setup();
    s = checkInWithCode(s, "u2", "0421", at(11, 0)).state;
    s = checkInWithCode(s, "u3", "0421", at(11, 0)).state;
    const l = leave(s, "u4", at(11, 5), seq());
    if (!l.ok) throw new Error("setup");
    return l.state; // u1 confirmed (not arrived), u2/u3 arrived, u4 left
  }

  it("AC-03-33: closeWindow reports arrived or no-show with cause", () => {
    const r = closeWindow(closedState(), at(11, 30, 1));
    if (!r.ok) throw new Error("expected ok");
    expect(r.members).toEqual([
      { userId: "u1", result: "no-show", cause: "not arrived" },
      { userId: "u2", result: "arrived" },
      { userId: "u3", result: "arrived" },
      { userId: "u4", result: "no-show", cause: "left" },
    ]);
  });

  it("AC-03-33a: closeWindow at 11:30:00 or earlier fails with WINDOW_OPEN", () => {
    for (const t of [at(11, 30, 0), at(11, 0), at(10, 0)]) {
      const r = closeWindow(closedState(), t);
      expect(r.ok === false && r.reason).toBe("WINDOW_OPEN");
    }
  });

  it("AC-03-34: 3 or more arrived → held", () => {
    let s = closedState();
    s = checkInWithCode(s, "u1", "0421", at(11, 10)).state;
    const r = closeWindow(s, at(11, 31));
    expect(r.ok && r.breakfast).toBe("held");
  });

  it("AC-03-35: fewer than 3 arrived → not held", () => {
    const r = closeWindow(closedState(), at(11, 31));
    expect(r.ok && r.breakfast).toBe("not held");
  });

  it("AC-03-36: closeWindow does not check group composition", () => {
    // The module has no gender data; 3 arrived → held regardless of who they are.
    let s = setup();
    for (const id of ["u1", "u2", "u3"]) s = checkInWithCode(s, id, "0421", at(11, 0)).state;
    const r = closeWindow(s, at(12, 0));
    expect(r.ok && r.breakfast).toBe("held");
  });
});

describe("edge cases", () => {
  it("EC-03-1: everyone a first-timer → tie-break among all confirmed", () => {
    const b = breakfast();
    b.members.forEach((m) => (m.attendedCount = 0));
    const r = createCheckIn(b, at(0, 0), seq(0.99, 0.1234));
    expect(r.ok && r.holderUserId).toBe("u4"); // floor(0.99 × 4) = 3
    expect(r.ok && r.code).toBe("1234");
  });

  it("EC-03-2: no holder and no tap → nobody checked in is not arrived", () => {
    const r = closeWindow(setup(), at(11, 31));
    expect(r.ok && r.members.every((m) => m.result === "no-show")).toBe(true);
    expect(r.ok && r.breakfast).toBe("not held");
  });

  it("EC-03-3: code with spaces or missing leading zeros → INVALID_FORMAT", () => {
    const b = breakfast();
    const r0 = createCheckIn(b, at(0, 0), seq(0, 0.0042));
    if (!r0.ok) throw new Error("setup");
    for (const input of ["42", " 0042", "0 042"]) {
      const r = checkInWithCode(r0.state, "u2", input, at(11, 0));
      expect(r.ok === false && r.reason).toBe("INVALID_FORMAT");
    }
    expect(checkInWithCode(r0.state, "u2", "0042", at(11, 0)).ok).toBe(true);
  });

  it("EC-03-6: locked member cannot trigger a handover", () => {
    const s = lock(setup(), "u2");
    const r = tapImHere(s, "u2", at(11, 20), seq(0.9999));
    expect(r.ok === false && r.reason).toBe("LOCKED");
  });

  it("failure returns the input state unchanged (3.1)", () => {
    const s = setup();
    const r = tapImHere(s, "u3", at(11, 0), seq());
    expect(r.state).toBe(s);
  });
});
