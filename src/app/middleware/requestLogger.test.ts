import express from "express";
import request from "supertest";
import { expect, it, vi } from "vitest";
import { logger } from "../shared/logger.js";
import { requestLogger } from "./requestLogger.js";

it("writes down no code of a link and no search", async () => {
  const info = vi.spyOn(logger, "info").mockReturnValue();
  const app = express().use(requestLogger);
  for (const path of ["/api/v1/replies/Ab3dEf7h?from=sms", "/api/v1/replies/Ab3dEf7h/stop", "/api/v1/contacts?find=01712345678"]) await request(app).get(path);
  const lines = info.mock.calls.map(([line]) => /GET (\S+) 404/.exec(line)?.[1]);
  expect(lines).toEqual(["/api/v1/replies/…", "/api/v1/replies/…/stop", "/api/v1/contacts"]);
});
