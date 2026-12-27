import { afterEach, expect, it, vi } from "vitest";
import { navigate, reload } from "./navigate";

afterEach(() => vi.unstubAllGlobals());

it("AC-02-55: reload calls location.reload() exactly once, and navigate is a full page load", () => {
  const location = { reload: vi.fn(), assign: vi.fn() };
  vi.stubGlobal("window", { location });
  reload();
  expect(location.reload).toHaveBeenCalledTimes(1);
  navigate("/en/account");
  expect(location.assign).toHaveBeenCalledExactlyOnceWith("/en/account");
});
