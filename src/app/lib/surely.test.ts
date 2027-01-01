import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { surely } from "./surely.js";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("tries again when the database was away for a moment", async () => {
  const write = vi.fn().mockRejectedValueOnce(new Error("away")).mockRejectedValueOnce(new Error("away")).mockResolvedValue("done");
  const result = surely("A test", write);
  await vi.runAllTimersAsync();
  expect(await result).toBe("done");
  expect(write).toHaveBeenCalledTimes(3);
});

it("says so in the end when it never works", async () => {
  const write = vi.fn().mockRejectedValue(new Error("away"));
  const result = expect(surely("A test", write)).rejects.toThrow("away");
  await vi.runAllTimersAsync();
  await result;
  expect(write).toHaveBeenCalledTimes(4);
});
