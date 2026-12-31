import { Response } from "express";

interface IResponseData<T> {
  httpStatus: number;
  success: boolean;
  message: string;
  data?: T;
  meta?: {
    page: number;
    limit: number;
    total: number;
    totalPage: number;
  };
}

const sendResponse = <T>(res: Response, payload: IResponseData<T>) => {
  res.status(payload.httpStatus).json({
    success: payload.success,
    message: payload.message,
    meta: payload.meta,
    data: payload.data,
  });
};

export default sendResponse;
