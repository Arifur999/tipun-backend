import { expect, it, vi } from "vitest";
import { Browser } from "../../test/website.js";
import { logger } from "../shared/logger.js";

it("writes down no code of a link and no search", async () => {
  const info = vi.spyOn(logger, "info");
  const browser = new Browser();
  await browser.read("/replies/Ab3dEf7h?from=sms");
  await browser.write("/replies/Ab3dEf7h/stop");
  const lines = info.mock.calls.map(([line]) => String(line)).join("\n");
  expect(lines).toContain("/replies/… ");
  expect(lines).not.toMatch(/Ab3dEf7h|from=sms/);
});
