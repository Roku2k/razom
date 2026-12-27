import { expect, it } from "vitest";
import { photoSize } from "./size";

for (const [from, to] of [
  [[4032, 3024], [1080, 810]],
  [[3024, 4032], [810, 1080]],
  [[4000, 1000], [1600, 400]],
  [[600, 500], [600, 500]],
  [[4000, 3001], [1080, 810]],
  [[1600, 400], [1600, 400]],
]) {
  it(`AC-02-38: ${from.join(" × ")} becomes ${to.join(" × ")}`, () => {
    expect(photoSize(from[0], from[1])).toEqual({ width: to[0], height: to[1] });
  });
}
