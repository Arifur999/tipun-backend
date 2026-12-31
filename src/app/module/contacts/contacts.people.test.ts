import { describe, expect, it } from "vitest";
import { newCustomer, type Browser } from "../../../test/website.js";

const people = [
  { name: "Rahima Begum", phone: "01711000001" },
  { name: "Karim", phone: "01711000002" },
  { name: "100% cotton", phone: "01811000003" },
];

async function oneList() {
  const { browser } = await newCustomer();
  const { id } = (await browser.write("/contacts/lists", { name: "Winter offer", people })).body.data as { id: string };
  return { browser, id };
}
const names = async (browser: Browser, id: string, find: string) =>
  (await browser.read(`/contacts/lists/${id}/people?find=${encodeURIComponent(find)}`)).body.data.map((person: { name: string }) => person.name);

describe("the people in a list", () => {
  it("finds someone by a piece of the name or number", async () => {
    const { browser, id } = await oneList();
    expect(await names(browser, id, "rahima")).toEqual(["Rahima Begum"]);
    expect(await names(browser, id, "০১৭১১")).toEqual(["Rahima Begum", "Karim"]);
    expect(await names(browser, id, "+880 1811-000003")).toEqual(["100% cotton"]);
    // % and _ are ordinary letters here, not "anything"
    expect(await names(browser, id, "%")).toEqual(["100% cotton"]);
    expect(await names(browser, id, "_")).toEqual([]);
  });

  it("adds one person, once", async () => {
    const { browser, id } = await oneList();
    expect((await browser.write(`/contacts/lists/${id}/people`, { name: "Salma", phone: "01911-000004" })).status).toBe(201);
    expect((await browser.write(`/contacts/lists/${id}/people`, { phone: "+8801911000004" })).body.code).toBe("ALREADY_EXISTS");
    expect((await browser.write(`/contacts/lists/${id}/people`, { phone: "029123456" })).body.code).toBe("VALIDATION_FAILED");
    expect((await browser.read(`/contacts/lists/${id}`)).body.data.people).toBe(4);
  });

  it("removes one person", async () => {
    const { browser, id } = await oneList();
    const [first] = (await browser.read(`/contacts/lists/${id}/people`)).body.data;
    expect((await browser.remove(`/contacts/lists/${id}/people/${first.id}`)).status).toBe(200);
    expect(await names(browser, id, "")).toEqual(["Karim", "100% cotton"]);
    expect((await browser.remove(`/contacts/lists/${id}/people/${first.id}`)).body.code).toBe("NOT_FOUND");
  });
});

describe("people who asked to stop", () => {
  it("marks them in every list of this customer, and only there", async () => {
    const { browser, id } = await oneList();
    expect((await browser.write("/contacts/stopped", { phone: "01711 000002" })).status).toBe(200);
    expect((await browser.write("/contacts/stopped", { phone: "+8801711000002" })).status).toBe(200);
    const inside = (await browser.read(`/contacts/lists/${id}/people`)).body.data;
    expect(inside.map((person: { stopped: boolean }) => person.stopped)).toEqual([false, true, false]);
    expect((await browser.read("/contacts/stopped")).body.meta.total).toBe(1);

    const other = await oneList();
    const theirs = (await other.browser.read(`/contacts/lists/${other.id}/people`)).body.data;
    expect(theirs.some((person: { stopped: boolean }) => person.stopped)).toBe(false);
    expect((await other.browser.read("/contacts/stopped")).body.data).toEqual([]);
  });

  it("lets only the customer who added a number take it off again", async () => {
    const { browser } = await oneList();
    await browser.write("/contacts/stopped", { phone: "01711000002" });
    const [number] = (await browser.read("/contacts/stopped")).body.data;
    const { browser: stranger } = await newCustomer();
    expect((await stranger.remove(`/contacts/stopped/${number.id}`)).body.code).toBe("NOT_FOUND");
    expect((await browser.remove(`/contacts/stopped/${number.id}`)).status).toBe(200);
    expect((await browser.read("/contacts/stopped")).body.data).toEqual([]);
  });
});
