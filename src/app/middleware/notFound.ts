import { NextFunction, Request, Response } from "express";
import AppError from "../errorHelpers/AppError.js";

const notFound = (_req: Request, _res: Response, next: NextFunction) => next(new AppError("NOT_FOUND"));

export default notFound;
