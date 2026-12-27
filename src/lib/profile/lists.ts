/** The fixed lists of spec 02, section 7. An ID is never changed or reused. */
export const INTEREST_GROUPS = ["active", "city", "food", "culture", "ideas"] as const;

export const INTERESTS: readonly { id: string; group: (typeof INTEREST_GROUPS)[number] }[] = [
  ...["running", "kickboxing", "yoga", "cycling", "football", "hiking"].map((id) => ({ id, group: "active" as const })),
  ...["beach", "travel", "sailing", "photography", "animals", "city_walks"].map((id) => ({ id, group: "city" as const })),
  ...["coffee", "cooking", "baking", "wine", "restaurants", "healthy_food"].map((id) => ({ id, group: "food" as const })),
  ...["books", "movies", "music", "theatre", "art", "history"].map((id) => ({ id, group: "culture" as const })),
  ...["startups", "design", "technology", "psychology", "languages", "board_games"].map((id) => ({ id, group: "ideas" as const })),
];

export const ICEBREAKER_IDS = [
  "ideal_saturday",
  "ask_me",
  "lately",
  "best_breakfast",
  "talk_for_hours",
  "favorite_place",
  "learn_this_year",
  "make_me_laugh",
] as const;

export const INTEREST_IDS: ReadonlySet<string> = new Set(INTERESTS.map((i) => i.id));
export const ICEBREAKER_ID_SET: ReadonlySet<string> = new Set(ICEBREAKER_IDS);
