// Check-in with group code — pure domain logic. Spec: specs/03-check-in-code.md (v5).
// No clock reads, no randomness of its own, no storage, no mutation of inputs.

export type MemberStatus = "confirmed" | "left" | "arrived";

export type Member = {
  userId: string;
  status: MemberStatus;
  attendedCount: number;
  failedAttempts: number;
};

export type CheckInState = {
  breakfastId: string;
  startsAt: Date;
  members: Member[];
  holderUserId: string | null;
  code: string;
  createdAt: Date;
  revokedCodes: { code: string; revokedAt: Date }[];
  handoverDone: boolean;
};

export type FailureReason =
  | "BREAKFAST_CANCELLED"
  | "NOT_ENOUGH_CONFIRMED"
  | "WINDOW_CLOSED"
  | "NOT_CONFIRMED"
  | "ALREADY_ARRIVED"
  | "LOCKED"
  | "INVALID_FORMAT"
  | "WRONG_CODE"
  | "NOT_HOLDER"
  | "CODE_REQUIRED"
  | "CANNOT_LEAVE_AFTER_ARRIVAL"
  | "WINDOW_OPEN";

export type Failure = { ok: false; state: CheckInState; reason: FailureReason };

/** createCheckIn has no input state, so its failure carries no state. */
export type CreateFailure = {
  ok: false;
  reason: "BREAKFAST_CANCELLED" | "NOT_ENOUGH_CONFIRMED";
};

export type BreakfastInput = {
  id: string;
  startsAt: Date;
  status: "planned" | "cancelled" | "held" | "not held";
  members: { userId: string; status: string; attendedCount: number }[];
};

export type MemberResult =
  | { userId: string; result: "arrived" }
  | { userId: string; result: "no-show"; cause: "not arrived" | "left" };

export type RandomFn = () => number;

const MINUTE = 60_000;
export const MIN_CONFIRMED = 3;
export const MAX_FAILED_ATTEMPTS = 5;
const WINDOW_BEFORE = 10 * MINUTE;
const WINDOW_AFTER = 30 * MINUTE;
const HANDOVER_AFTER = 15 * MINUTE;
const MIN_ARRIVED_FOR_HELD = 3;

// Offsets are applied to the absolute instant `startsAt`, so the window is
// 10:50–11:30 Europe/Kyiv local time on DST-change days too.
function windowBounds(startsAt: Date) {
  const s = startsAt.getTime();
  return {
    open: s - WINDOW_BEFORE,
    close: s + WINDOW_AFTER,
    handover: s + HANDOVER_AFTER,
  };
}

function isWindowOpen(state: CheckInState, now: Date): boolean {
  const { open, close } = windowBounds(state.startsAt);
  const t = now.getTime();
  return t >= open && t <= close;
}

function fail(state: CheckInState, reason: FailureReason): Failure {
  return { ok: false, state, reason };
}

function findMember(state: CheckInState, userId: string): Member | undefined {
  return state.members.find((m) => m.userId === userId);
}

function updateMember(
  state: CheckInState,
  userId: string,
  patch: Partial<Member>,
): Member[] {
  return state.members.map((m) => (m.userId === userId ? { ...m, ...patch } : m));
}

/** Highest attendedCount wins; ties are broken with one draw (only if tied). */
function chooseHolder(
  candidates: { userId: string; attendedCount: number }[],
  random: RandomFn,
): string | null {
  if (candidates.length === 0) return null;
  const best = Math.max(...candidates.map((c) => c.attendedCount));
  const tied = candidates
    .filter((c) => c.attendedCount === best)
    .map((c) => c.userId)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)); // plain code-unit order
  if (tied.length === 1) return tied[0];
  return tied[Math.floor(random() * tied.length)];
}

function drawCode(random: RandomFn): string {
  return String(Math.floor(random() * 10000)).padStart(4, "0");
}

/** Draws until the code differs from every excluded code. */
function drawNewCode(random: RandomFn, excluded: Set<string>): string {
  let code = drawCode(random);
  while (excluded.has(code)) code = drawCode(random);
  return code;
}

export function createCheckIn(
  breakfast: BreakfastInput,
  now: Date,
  random: RandomFn,
):
  | { ok: true; state: CheckInState; holderUserId: string; code: string }
  | CreateFailure {
  if (breakfast.status === "cancelled") {
    return { ok: false, reason: "BREAKFAST_CANCELLED" };
  }
  const seen = new Set<string>();
  const confirmed: Member[] = [];
  for (const m of breakfast.members) {
    if (m.status !== "confirmed" || seen.has(m.userId)) continue;
    seen.add(m.userId);
    confirmed.push({
      userId: m.userId,
      status: "confirmed",
      attendedCount: m.attendedCount,
      failedAttempts: 0,
    });
  }
  if (confirmed.length < MIN_CONFIRMED) {
    return { ok: false, reason: "NOT_ENOUGH_CONFIRMED" };
  }
  const holderUserId = chooseHolder(confirmed, random);
  const code = drawCode(random); // first code: nothing to collide with
  return {
    ok: true,
    holderUserId: holderUserId as string,
    code,
    state: {
      breakfastId: breakfast.id,
      startsAt: breakfast.startsAt,
      members: confirmed,
      holderUserId,
      code,
      createdAt: now,
      revokedCodes: [],
      handoverDone: false,
    },
  };
}

export function requestCode(
  state: CheckInState,
  userId: string,
  now: Date,
): { ok: true; state: CheckInState; code: string } | Failure {
  if (!isWindowOpen(state, now)) return fail(state, "WINDOW_CLOSED");
  const member = findMember(state, userId);
  if (
    !member ||
    member.status === "left" ||
    state.holderUserId === null ||
    state.holderUserId !== userId
  ) {
    return fail(state, "NOT_HOLDER");
  }
  return { ok: true, state, code: state.code };
}

export function checkInWithCode(
  state: CheckInState,
  userId: string,
  input: string,
  now: Date,
): { ok: true; state: CheckInState } | Failure {
  if (!isWindowOpen(state, now)) return fail(state, "WINDOW_CLOSED");
  const member = findMember(state, userId);
  if (!member || member.status === "left") return fail(state, "NOT_CONFIRMED");
  if (member.status === "arrived") return fail(state, "ALREADY_ARRIVED");
  if (member.failedAttempts >= MAX_FAILED_ATTEMPTS) return fail(state, "LOCKED");
  if (!/^[0-9]{4}$/.test(input)) return fail(state, "INVALID_FORMAT");
  if (input !== state.code) {
    return {
      ok: false,
      reason: "WRONG_CODE",
      state: {
        ...state,
        members: updateMember(state, userId, {
          failedAttempts: member.failedAttempts + 1,
        }),
      },
    };
  }
  return {
    ok: true,
    state: { ...state, members: updateMember(state, userId, { status: "arrived" }) },
  };
}

export function tapImHere(
  state: CheckInState,
  userId: string,
  now: Date,
  random: RandomFn,
): { ok: true; state: CheckInState; handover: boolean } | Failure {
  if (!isWindowOpen(state, now)) return fail(state, "WINDOW_CLOSED");
  const member = findMember(state, userId);
  if (!member || member.status === "left") return fail(state, "NOT_CONFIRMED");
  if (member.status === "arrived") return fail(state, "ALREADY_ARRIVED");
  if (member.failedAttempts >= MAX_FAILED_ATTEMPTS) return fail(state, "LOCKED");

  if (state.holderUserId === userId) {
    return {
      ok: true,
      handover: false,
      state: { ...state, members: updateMember(state, userId, { status: "arrived" }) },
    };
  }

  const holder =
    state.holderUserId === null ? undefined : findMember(state, state.holderUserId);
  const holderArrived = holder?.status === "arrived";
  const handoverPossible =
    !state.handoverDone &&
    !holderArrived &&
    (state.holderUserId === null ||
      now.getTime() >= windowBounds(state.startsAt).handover);
  if (!handoverPossible) return fail(state, "CODE_REQUIRED");

  const code = drawNewCode(
    random,
    new Set([state.code, ...state.revokedCodes.map((r) => r.code)]),
  );
  return {
    ok: true,
    handover: true,
    state: {
      ...state,
      members: state.members.map((m) => ({
        ...m,
        failedAttempts: 0,
        status: m.userId === userId ? "arrived" : m.status,
      })),
      holderUserId: userId,
      code,
      createdAt: now,
      revokedCodes: [...state.revokedCodes, { code: state.code, revokedAt: now }],
      handoverDone: true,
    },
  };
}

export function leave(
  state: CheckInState,
  userId: string,
  now: Date,
  random: RandomFn,
): { ok: true; state: CheckInState } | Failure {
  const member = findMember(state, userId);
  if (!member || member.status === "left") return fail(state, "NOT_CONFIRMED");
  if (member.status === "arrived") return fail(state, "CANNOT_LEAVE_AFTER_ARRIVAL");

  const members = updateMember(state, userId, { status: "left" });
  let holderUserId = state.holderUserId;
  if (state.holderUserId === userId) {
    if (now.getTime() < windowBounds(state.startsAt).open) {
      // Before the window: re-choose by ranking; the code stays the same.
      holderUserId = chooseHolder(
        members.filter((m) => m.status === "confirmed"),
        random,
      );
    } else {
      holderUserId = null;
    }
  }
  return { ok: true, state: { ...state, members, holderUserId } };
}

export function closeWindow(
  state: CheckInState,
  now: Date,
):
  | {
      ok: true;
      state: CheckInState;
      members: MemberResult[];
      breakfast: "held" | "not held";
    }
  | Failure {
  if (now.getTime() <= windowBounds(state.startsAt).close) {
    return fail(state, "WINDOW_OPEN");
  }
  const members: MemberResult[] = state.members.map((m) =>
    m.status === "arrived"
      ? { userId: m.userId, result: "arrived" }
      : {
          userId: m.userId,
          result: "no-show",
          cause: m.status === "left" ? "left" : "not arrived",
        },
  );
  const arrived = members.filter((m) => m.result === "arrived").length;
  // Group composition is deliberately not checked here (AC-03-36).
  return {
    ok: true,
    state,
    members,
    breakfast: arrived >= MIN_ARRIVED_FOR_HELD ? "held" : "not held",
  };
}
