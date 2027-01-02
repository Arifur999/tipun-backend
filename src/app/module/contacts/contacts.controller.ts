import type { Response } from "express";
import status from "http-status";
import catchAsync from "../../shared/catchAsync.js";
import { metaOf, readFind, readId, readPaging } from "../../shared/paging.js";
import sendResponse from "../../shared/sendResponse.js";
import type { Customer, Visitor } from "../auth/auth.interface.js";
import { ListService } from "./contacts.lists.js";
import { PeopleService } from "./contacts.people.js";
import { StoppedService } from "./contacts.stopped.js";

const customerOf = (res: Response) => res.locals.me as Customer;
const visitorOf = (res: Response) => res.locals.visitor as Visitor;

const lists = catchAsync(async (req, res) => {
  const paging = readPaging(req);
  const { lists: data, total } = await ListService.all(customerOf(res), paging);
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Your lists", data, meta: metaOf(paging, total) });
});

const saveList = catchAsync(async (req, res) => {
  const data = await ListService.save(req.body, customerOf(res), visitorOf(res));
  sendResponse(res, { httpStatus: status.CREATED, success: true, message: "List saved", data });
});

const list = catchAsync(async (req, res) => {
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Your list", data: await ListService.get(readId(req), customerOf(res)) });
});

const renameList = catchAsync(async (req, res) => {
  await ListService.rename(readId(req), req.body.name, customerOf(res), visitorOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "List renamed" });
});

const addPeople = catchAsync(async (req, res) => {
  const data = await ListService.addPeople(readId(req), req.body, customerOf(res), visitorOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "People added", data });
});

const deleteList = catchAsync(async (req, res) => {
  await ListService.remove(readId(req), customerOf(res), visitorOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "List deleted" });
});

const people = catchAsync(async (req, res) => {
  const paging = readPaging(req);
  const { people: data, total } = await PeopleService.all(readId(req), readFind(req), customerOf(res), paging);
  sendResponse(res, { httpStatus: status.OK, success: true, message: "People in the list", data, meta: metaOf(paging, total) });
});

const addPerson = catchAsync(async (req, res) => {
  await PeopleService.add(readId(req), req.body, customerOf(res));
  sendResponse(res, { httpStatus: status.CREATED, success: true, message: "Person added" });
});

const removePerson = catchAsync(async (req, res) => {
  await PeopleService.remove(readId(req), readId(req, "personId"), customerOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Person removed" });
});

const stopped = catchAsync(async (req, res) => {
  const paging = readPaging(req);
  const { numbers: data, total } = await StoppedService.all(customerOf(res), paging);
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Numbers that asked to stop", data, meta: metaOf(paging, total) });
});

const stopNumber = catchAsync(async (req, res) => {
  await StoppedService.add(req.body.phone, customerOf(res), visitorOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Number stopped" });
});

const allowNumber = catchAsync(async (req, res) => {
  await StoppedService.remove(readId(req), customerOf(res), visitorOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Number allowed again" });
});

export const ContactController = {
  lists,
  saveList,
  list,
  renameList,
  addPeople,
  deleteList,
  people,
  addPerson,
  removePerson,
  stopped,
  stopNumber,
  allowNumber,
};
