import { expect, it } from "vitest";
import { toAppError } from "./toAppError.js";

it.each([
  [{ status: "BAD_REQUEST", statusCode: 400 }, "BAD_REQUEST"],
  [{ status: 413, statusCode: 413 }, "BAD_REQUEST"],
  [{ status: "INTERNAL_SERVER_ERROR", statusCode: 500 }, "SOMETHING_WRONG"],
  [new Error("the password of the database is ..."), "SOMETHING_WRONG"],
])("turns %o into %s", (error, code) => expect(toAppError(error).code).toBe(code));
