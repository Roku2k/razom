import { ICEBREAKER_IDS } from "./lists";

export type IcebreakerId = (typeof ICEBREAKER_IDS)[number];
export type Card = { questionId: IcebreakerId; answer: string };

/** The two cards of step 3: the saved answers, then the first questions that are not on the other card. */
export function startCards(saved: readonly { questionId: string; answer: string }[]): Card[] {
  const cards = saved.slice(0, 2).map((card) => ({ ...card }) as Card);
  for (const questionId of ICEBREAKER_IDS) {
    if (cards.length < 2 && cards.every((card) => card.questionId !== questionId)) {
      cards.push({ questionId, answer: "" });
    }
  }
  return cards;
}

/** The next question of the list, after the last one the first, without the one on the other card. */
export function nextQuestion(current: IcebreakerId, other: IcebreakerId): IcebreakerId {
  let index = ICEBREAKER_IDS.indexOf(current);
  do index = (index + 1) % ICEBREAKER_IDS.length;
  while (ICEBREAKER_IDS[index] === other);
  return ICEBREAKER_IDS[index];
}

/** What a field with at most `max` characters shows after a change. A character is one code point. */
export function limitText(before: string, after: string, max: number): string {
  const characters = [...after];
  if (characters.length <= max) return after;
  // One more character typed into a full field is not accepted. A longer text is cut.
  if (characters.length === max + 1 && [...before].length === max) return before;
  return characters.slice(0, max).join("");
}
