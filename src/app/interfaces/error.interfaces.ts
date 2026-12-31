import type { ErrorCode } from "../errorHelpers/AppError.js";

export interface IError {
  path: string;
  message: string;
}

export interface IErrorResponse {
  success: false;
  code: ErrorCode;
  message: string;
  errorSource: IError[];
  /** Quote this to support so they can find the log line */
  requestId?: string;
}
