import { describe, expect, it } from "vitest";
import { Browser, fillUp, newCustomer } from "../../../test/website.js";
import { prisma } from "../../lib/prisma.js";
import { CONTACT_LIMITS } from "./contacts.limits.js";
import { MAX_STORED } from "./contacts.validation.js";

const people = [{ name: "রহিমা বেগম", phone: "01711000001" }, { name: "Karim", phone: "+8801711000002" }, { phone: "০১৭১১০০০০০৩" }];
const save = (browser: Browser, form: object = {}) => browser.write("/contacts/lists", { name: "Winter offer", people, ...form });
const numbers = (count: number) => Array.from({ length: count }, (_, n) => ({ name: `Person ${n}`, phone: `018${String(n).padStart(8, "0")}` }));

describe("saving a list", () => {
  it("keeps every person once and says what was left out", async () => {
    const { browser } = await newCustomer();
    const saved = await save(browser, { people: [...people, { name: "Rahima again", phone: "8801711000001" }, { name: "Landline", phone: "029123456" }] });
    expect(saved.status).toBe(201);
    expect(saved.body.data).toMatchObject({ people: 3, repeated: 1, wrong: 1 });

    const inside = (await browser.read(`/contacts/lists/${saved.body.data.id}/people`)).body;
    expect(inside.meta.total).toBe(3);
    expect(inside.data.map((person: { name: string; phone: string }) => [person.name, person.phone])).toEqual([
      ["রহিমা বেগম", "+8801711000001"],
      ["Karim", "+8801711000002"],
      [null, "+8801711000003"],
    ]);
  });

  it("takes 10,000 people, in the order of the file, and not one more", async () => {
    const { browser } = await newCustomer();
    const saved = await save(browser, { people: numbers(10_000) });
    expect(saved.body.data.people).toBe(10_000);
    for (const page of [1, 250, 500]) {
      const { data } = (await browser.read(`/contacts/lists/${saved.body.data.id}/people?page=${page}`)).body;
      expect(data.map((person: { name: string }) => person.name)).toEqual(
        numbers(page * 20)
          .slice(-20)
          .map(({ name }) => name),
      );
    }
    expect((await save(browser, { name: "Too long", people: numbers(10_001) })).body.code).toBe("VALIDATION_FAILED");
  });

  it("refuses a list without one good number, a used name and odd names", async () => {
    const { browser } = await newCustomer();
    expect((await save(browser, { people: [{ name: "Landline", phone: "029123456" }] })).body.code).toBe("VALIDATION_FAILED");
    expect((await save(browser, { people: [] })).body.code).toBe("VALIDATION_FAILED");
    expect((await save(browser, { name: " " })).body.code).toBe("VALIDATION_FAILED");
    expect((await save(browser, { people: [{ name: "<script>", phone: "01711000001" }] })).body.code).toBe("VALIDATION_FAILED");
    expect((await save(browser, { people: [{ name: "a\u0000b", phone: "01711000001" }] })).body.code).toBe("VALIDATION_FAILED");
    expect((await browser.read("/contacts/lists")).body.data).toEqual([]);

    await save(browser);
    expect((await save(browser)).body.code).toBe("ALREADY_EXISTS");
    const { browser: other } = await newCustomer();
    expect((await save(other)).status).toBe(201);
  });

  it("keeps a name without signs nobody sees, but with the ones Bangla needs", async () => {
    const { browser } = await newCustomer();
    const names = [
      { name: "Ra\u200Bhim", phone: "01711000001" },
      { name: "র\u200D্যাব", phone: "01711000002" },
    ];
    const { id } = (await save(browser, { people: names })).body.data;
    const inside = (await browser.read(`/contacts/lists/${id}/people`)).body.data as { name: string }[];
    expect(inside.map(({ name }) => name).sort()).toEqual(["Rahim", "র\u200D্যাব"]);
    expect((await save(browser, { name: "\u200B\u2800" })).status).toBe(400);
  });

  it("stops someone who uploads list after list", async () => {
    const { browser, businessId } = await newCustomer();
    await fillUp(CONTACT_LIMITS.saveList, businessId);
    expect((await save(browser)).body.code).toBe("TOO_MANY_TRIES");
  });

  // Fills the database with a full account first, which takes a slow computer a while
  it("keeps the limit for all lists together, also with uploads at the same moment", { timeout: 60_000 }, async () => {
    const { browser, businessId } = await newCustomer();
    const { id } = await prisma.contactList.create({ data: { businessId, name: "Almost full" } });
    await prisma.$executeRaw`
      INSERT INTO contacts (id, "listId", phone) SELECT gen_random_uuid(), ${id}::uuid, '+88019' || lpad(n::text, 8, '0') FROM generate_series(1, ${MAX_STORED - 1500}::int) n`;
    const answers = await Promise.all(["A", "B", "C", "D"].map((name) => save(browser, { name, people: numbers(1000) })));
    expect(answers.map(({ body }) => body.code).sort()).toEqual(["LISTS_FULL", "LISTS_FULL", "LISTS_FULL", undefined]);
  });

  it("asks for a login before it reads a large upload", async () => {
    const answer = await save(new Browser(), { people: numbers(10_000) });
    expect(answer.body.code).toBe("NOT_LOGGED_IN");
  });
});

describe("a customer's lists", () => {
  it("shows them newest first with how many people are in each", async () => {
    const { browser } = await newCustomer();
    await save(browser);
    await save(browser, { name: "My team", people: people.slice(0, 1) });
    const { data, meta } = (await browser.read("/contacts/lists")).body;
    expect(data.map((list: { name: string; people: number }) => [list.name, list.people])).toEqual([
      ["My team", 1],
      ["Winter offer", 3],
    ]);
    expect(meta.total).toBe(2);
  });

  it("deletes a list with everyone in it", async () => {
    const { browser } = await newCustomer();
    const { id } = (await save(browser)).body.data;
    expect((await browser.remove(`/contacts/lists/${id}`)).status).toBe(200);
    expect((await browser.read(`/contacts/lists/${id}`)).body.code).toBe("NOT_FOUND");
    expect(await prisma.contact.count({ where: { listId: id } })).toBe(0);
    expect((await browser.remove(`/contacts/lists/${id}`)).body.code).toBe("NOT_FOUND");
  });

  it("gives a list another name, but not one that is taken", async () => {
    const { browser, userId } = await newCustomer();
    const { id } = (await save(browser)).body.data;
    await save(browser, { name: "Eid offer" });
    expect((await browser.change(`/contacts/lists/${id}`, { name: " Old customers " })).status).toBe(200);
    expect((await browser.read(`/contacts/lists/${id}`)).body.data.name).toBe("Old customers");
    expect((await browser.change(`/contacts/lists/${id}`, { name: "Eid offer" })).body.code).toBe("ALREADY_EXISTS");
    expect((await browser.change(`/contacts/lists/${id}`, { name: "<b>" })).body.code).toBe("VALIDATION_FAILED");
    expect(await prisma.activityLog.count({ where: { userId, action: "list.changed" } })).toBe(1);
  });

  it("adds a file to a list, and leaves who is in it as they are", async () => {
    const { browser } = await newCustomer();
    const { id } = (await save(browser)).body.data;
    const more = [{ name: "Rahima again", phone: "01711000001" }, { name: "Salma", phone: "01911000004" }, { phone: "01911000004" }, { phone: "12" }];
    const added = await browser.write(`/contacts/lists/${id}/people/many`, { people: more });
    expect(added.body.data).toEqual({ people: 1, already: 1, repeated: 1, wrong: 1 });
    const { data } = (await browser.read(`/contacts/lists/${id}/people`)).body;
    expect(data.map(({ name }: { name: string }) => name)).toEqual(["রহিমা বেগম", "Karim", null, "Salma"]);
    // The same file once more
    expect((await browser.write(`/contacts/lists/${id}/people/many`, { people: more })).body.data).toMatchObject({ people: 0, already: 2 });
    expect((await browser.write(`/contacts/lists/${id}/people/many`, { people: [{ phone: "12" }] })).body.code).toBe("VALIDATION_FAILED");
  });

  it("never puts more than 10,000 people in a list, also with two files at the same moment", async () => {
    const { browser } = await newCustomer();
    const { id } = (await save(browser, { people: numbers(9_998) })).body.data;
    const file = (start: string) => browser.write(`/contacts/lists/${id}/people/many`, { people: [{ phone: `${start}1` }, { phone: `${start}2` }] });
    const answers = await Promise.all([file("0171100000"), file("0191100000")]);
    expect(answers.map(({ body }) => body.code).sort()).toEqual(["LIST_FULL", undefined]);
    expect((await browser.write(`/contacts/lists/${id}/people`, { phone: "01611000009" })).body.code).toBe("LIST_FULL");
  });

  it("keeps every door shut for another customer", async () => {
    const { browser } = await newCustomer();
    const { id } = (await save(browser)).body.data;
    const [person] = (await browser.read(`/contacts/lists/${id}/people`)).body.data;
    const { browser: stranger } = await newCustomer();
    const answers = [
      await stranger.read(`/contacts/lists/${id}`),
      await stranger.read(`/contacts/lists/${id}/people`),
      await stranger.write(`/contacts/lists/${id}/people`, { phone: "01711000009" }),
      await stranger.remove(`/contacts/lists/${id}/people/${person.id}`),
      await stranger.write(`/contacts/lists/${id}/people/many`, { people: [{ phone: "01711000009" }] }),
      await stranger.change(`/contacts/lists/${id}`, { name: "Mine now" }),
      await stranger.remove(`/contacts/lists/${id}`),
    ];
    expect(answers.map((answer) => answer.body.code)).toEqual(Array(7).fill("NOT_FOUND"));
    expect((await browser.read(`/contacts/lists/${id}`)).body.data.people).toBe(3);
  });
});
