// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/navigate", () => ({ navigate: vi.fn(), reload: vi.fn() }));


import { navigate } from "@/lib/navigate";
import { INTEREST_GROUPS } from "@/lib/profile/lists";
import { IcebreakersStep } from "./icebreakers-step";
import { InterestsStep } from "./interests-step";
import { alerts, button, errorOf, fakeApi, field, flush, setup, text } from "./harness";

let user: UserEvent;
const m = text("en");
const t = m.profile;
beforeEach(() => {
  user = setup();
  vi.mocked(navigate).mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("step 2: interests", () => {
  const chips = () => screen.getAllByRole("button").filter((b) => b.hasAttribute("aria-pressed")) as HTMLButtonElement[];
  const on = () => chips().filter((c) => c.getAttribute("aria-pressed") === "true").map((c) => c.textContent);

  it("AC-02-42: 30 interests in five groups, with the saved ones on", () => {
    render(<InterestsStep lang="en" saved={["books", "coffee", "running"]} />);
    expect(chips()).toHaveLength(30);
    expect(chips().map((c) => c.textContent)).toEqual(Object.values(m.interests));
    for (const group of INTEREST_GROUPS) {
      const names = screen.getByRole("group", { name: m.interestGroups[group] }).querySelectorAll("button");
      expect(names).toHaveLength(6);
    }
    expect(on()).toEqual(["Running", "Coffee", "Books"]);
    expect(screen.getByText("3 of 7 chosen")).toBeTruthy();
  });

  it("AC-02-42: the 8th cannot be chosen until one is taken off", async () => {
    render(<InterestsStep lang="en" saved={["running", "yoga", "hiking", "beach", "travel", "coffee"]} />);
    await user.click(button("Books"));
    expect(screen.getByText("7 of 7 chosen")).toBeTruthy();
    expect(button("Art").disabled).toBe(true);
    await user.click(button("Art"));
    expect(on()).toHaveLength(7);
    await user.click(button("Yoga"));
    expect(button("Art").disabled).toBe(false);
  });

  it("AC-02-42: with 2 the error is shown and linked, and nothing is sent; a change removes it", async () => {
    const calls = fakeApi({ status: 200 });
    render(<InterestsStep lang="en" saved={["running", "yoga"]} />);
    await user.click(button(t.continue));
    expect(alerts()).toEqual([m.fieldErrors.interests]);
    const group = screen.getByRole("group", { name: t.interestsTitle });
    expect(errorOf(group)).toBe(m.fieldErrors.interests);
    expect(document.activeElement).toBe(group);
    expect(calls).toHaveLength(0);
    await user.click(button("Art"));
    expect(alerts()).toEqual([]);
  });

  it("AC-02-42: PATCH has them in the order chosen; one chosen again goes to the end", async () => {
    const calls = fakeApi({ status: 200, body: {} });
    render(<InterestsStep lang="en" saved={["books", "coffee", "running"]} />);
    await user.click(button("Art"));
    await user.click(button("Books"));
    await user.click(button("Books"));
    await user.click(button(t.continue));
    await flush();
    expect(calls[0].body).toEqual({ interests: ["coffee", "running", "art", "books"] });
    expect(navigate).toHaveBeenCalledWith("/en/profile/icebreakers");
  });

  it("AC-02-49: back goes to step 1 without a request", async () => {
    const calls = fakeApi({ status: 200 });
    render(<InterestsStep lang="en" saved={[]} />);
    await user.click(button(t.back));
    expect(navigate).toHaveBeenCalledExactlyOnceWith("/en/profile/about");
    expect(calls).toHaveLength(0);
  });
});

describe("step 3: icebreakers", () => {
  const ids = Object.keys(m.icebreakers) as (keyof typeof m.icebreakers)[];
  const show = (jobLine: string | null = null, icebreakers: { questionId: string; answer: string }[] = []) =>
    render(<IcebreakersStep lang="en" jobLine={jobLine} icebreakers={icebreakers} />);
  const areas = () => [...document.querySelectorAll("textarea")];
  const questions = () => areas().map((a) => a.labels[0].textContent);
  const other = (card: number) => screen.getAllByRole("button", { name: t.otherQuestionLabel })[card];
  const put = (el: Element, value: string) => fireEvent.change(el, { target: { value } });

  it("AC-02-43: starts with ideal_saturday and ask_me, with their examples", () => {
    show();
    expect(questions()).toEqual([m.icebreakers.ideal_saturday, m.icebreakers.ask_me]);
    expect(areas().map((a) => a.placeholder)).toEqual([m.icebreakerHints.ideal_saturday, m.icebreakerHints.ask_me]);
  });

  it("AC-02-43: starts with the saved answers in their order, then the first question that is free", () => {
    show("Teacher", [{ questionId: "ideal_saturday", answer: "Sea" }]);
    expect(field(t.jobLabel).value).toBe("Teacher");
    expect(questions()).toEqual([m.icebreakers.ideal_saturday, m.icebreakers.ask_me]);
    cleanup();
    show(null, [{ questionId: "lately", answer: "Maps" }, { questionId: "ask_me", answer: "Trips" }]);
    expect(questions()).toEqual([m.icebreakers.lately, m.icebreakers.ask_me]);
    expect(areas().map((a) => a.value)).toEqual(["Maps", "Trips"]);
  });

  it("AC-02-43: the other question skips the other card, goes round and keeps the answer", async () => {
    show();
    put(areas()[0], "My answer");
    const seen = [];
    for (let i = 0; i < 7; i++) {
      await user.click(other(0));
      seen.push(questions()[0]);
      expect(areas()[0].value).toBe("My answer");
    }
    expect(seen).toEqual([...ids.slice(2), ids[0]].map((id) => m.icebreakers[id]));
    await user.click(other(1));
    expect(questions()[1]).toBe(m.icebreakers.lately);
  });

  it("AC-02-44: 80 and 120 characters fit, the next one is not accepted, a longer paste is cut", async () => {
    show();
    const job = field(t.jobLabel);
    put(job, "😀".repeat(80));
    put(job, "😀".repeat(80) + "x");
    expect(job.value).toBe("😀".repeat(80));
    put(job, "x" + "😀".repeat(80));
    expect(job.value).toBe("😀".repeat(80));
    const answer = areas()[0];
    put(answer, "😀".repeat(120));
    put(answer, "😀".repeat(121));
    expect([...answer.value]).toHaveLength(120);
    put(answer, "");
    await user.click(answer);
    await user.paste("😀".repeat(200));
    expect(answer.value).toBe("😀".repeat(120));
    expect(screen.getByText("120 / 120")).toBeTruthy();
    put(areas()[1], "  ab ");
    expect(screen.getByText("5 / 120")).toBeTruthy();
  });

  it("AC-02-45, AC-05-31: Done sends the job line and only the cards with an answer", async () => {
    const calls = fakeApi({ status: 200, body: {} });
    show();
    put(field(t.jobLabel), " Teacher ");
    put(areas()[0], "   ");
    put(areas()[1], "My trip");
    await user.click(button(t.done));
    await flush();
    expect(calls.map((c) => c.body)).toEqual([
      { jobLine: "Teacher", icebreakers: [{ questionId: "ask_me", answer: "My trip" }] },
    ]);
    expect(navigate).toHaveBeenCalledWith("/en/home");
  });

  it("AC-02-45: with everything empty Done sends null and []", async () => {
    const calls = fakeApi({ status: 200, body: {} });
    show("Teacher", [{ questionId: "lately", answer: "Maps" }]);
    put(field(t.jobLabel), "");
    put(areas()[0], "");
    await user.click(button(t.done));
    await flush();
    expect(calls[0].body).toEqual({ jobLine: null, icebreakers: [] });
  });

  it("AC-02-45: AC-05-31: Skip opens /home and sends nothing", async () => {
    const calls = fakeApi({ status: 200 });
    show();
    put(field(t.jobLabel), "Teacher");
    await user.click(button(t.skip));
    expect(navigate).toHaveBeenCalledExactlyOnceWith("/en/home");
    expect(calls).toHaveLength(0);
  });

  it("AC-02-49: back goes to step 2 without a request", async () => {
    const calls = fakeApi({ status: 200 });
    show();
    await user.click(button(t.back));
    expect(navigate).toHaveBeenCalledExactlyOnceWith("/en/profile/interests");
    expect(calls).toHaveLength(0);
  });

  it("AC-02-50: fields are found by their labels, and the errors of the API are linked", async () => {
    fakeApi({
      status: 400,
      body: { error: { code: "VALIDATION_ERROR", fields: { jobLine: "job text", icebreakers: "answer text" } } },
    });
    show();
    await user.click(button(t.done));
    await flush();
    expect(errorOf(field(t.jobLabel))).toBe("job text");
    for (const area of areas()) expect(errorOf(area)).toBe("answer text");
    expect(document.activeElement).toBe(field(t.jobLabel));
  });
});
