import { beforeEach, describe, expect, it } from "vitest";
import { everyPage } from "../../../test/admin.js";
import { newSoftware } from "../../../test/software.js";
import { countSms, delivered, fillUp, newAdmin, PASSWORD, type Browser } from "../../../test/website.js";
import { backgroundDone } from "../../lib/background.js";
import { prisma } from "../../lib/prisma.js";
import { SAME_TEXT, shapeOf } from "./watch.bulk.js";
import type { WatchedView } from "./watch.interface.js";

const PLAIN = "Dear Karim, your parcel 4512 has left our shop.";
const LINKED = "Dear Karim, see your parcel 4512 on the map: nusrat.example/4512";

beforeEach(() => void delivered.mockReset().mockResolvedValue({ state: "SENT", supplierRef: "test" }));

describe("shapeOf", () => {
  it("is the same for everyone who gets the text, whatever their name and number", () => {
    expect(shapeOf("Dear Rahima Akter, your parcel 77 has left our shop.")).toBe(shapeOf(PLAIN));
    expect(shapeOf("প্রিয় করিম, আপনার অর্ডার ৪৫১২ রেডি। ধন্যবাদ")).toBe(shapeOf("প্রিয় রহিমা, আপনার অর্ডার ৭৭ রেডি। ধন্যবাদ"));
    expect(shapeOf("Dear Karim, your parcel is late.")).not.toBe(shapeOf(PLAIN));
  });
});

describe("the same SMS to very many people through the API", () => {
  type Mine = Awaited<ReturnType<typeof newSoftware>>;
  /** As if the same text had gone out so many times today */
  const sentBefore = ({ businessId }: Mine, text: string, max: number) => fillUp({ ...SAME_TEXT, max, minutes: 60 }, `${businessId}:${shapeOf(text)}`);
  const send = async ({ software }: Mine, text: string) => {
    const { status } = await software.send("/sms", { to: "01711000001", text });
    await backgroundDone();
    return status;
  };
  const flags = ({ businessId }: Mine) => prisma.flag.findMany({ where: { businessId }, orderBy: { createdAt: "asc" } });
  const find = async (admin: Browser, { businessId }: Mine) =>
    (await everyPage<WatchedView>(admin, "/admin/watch")).find(({ business }) => business.id === businessId);

  it("is listed for a Super Admin at a thousand, goes out all the same, and the customer hears nothing", async () => {
    const [{ browser: admin }, mine] = [await newAdmin(), await newSoftware()];
    await sentBefore(mine, PLAIN, 998);
    expect(await send(mine, PLAIN)).toBe(201);
    expect(await flags(mine)).toEqual([]);
    expect(await send(mine, PLAIN.replace("Karim", "Rahima"))).toBe(201);
    expect(await find(admin, mine)).toMatchObject({ heldAt: null, flags: [{ kind: "API", rule: "BULK", times: 1000, who: "Shop website" }] });
    expect(await send(mine, PLAIN)).toBe(201);
    expect(await flags(mine)).toHaveLength(1);
    expect((await mine.browser.read("/safety/warning")).body.data).toEqual({ held: false, warning: null });
    expect(countSms(mine.phone)).toBe(0);
  });

  it("is listed at a hundred already when it has a link", async () => {
    const mine = await newSoftware();
    await sentBefore(mine, PLAIN, 99);
    await sentBefore(mine, LINKED, 99);
    await send(mine, PLAIN);
    await send(mine, LINKED);
    expect(await flags(mine)).toMatchObject([{ rule: "BULK", text: LINKED, times: 100 }]);
  });

  it("is not listed again once a Super Admin found nothing wrong, unless there is another link in it", async () => {
    const [{ browser: admin }, mine] = [await newAdmin(), await newSoftware()];
    const again = async (text: string) => {
      await sentBefore(mine, text, 99);
      await send(mine, text);
      return (await flags(mine)).length;
    };
    expect(await again(LINKED)).toBe(1);
    expect(await again(LINKED)).toBe(1);
    const seenAt = (await find(admin, mine))?.seenAt;
    expect((await admin.write(`/admin/watch/${mine.businessId}/fine`, { seenAt, password: PASSWORD })).status).toBe(200);
    expect(await again(LINKED)).toBe(1);
    expect(await again(LINKED.replace("nusrat.example", "another.example"))).toBe(2);
  });

  it("does not take the place of the warning after a harmful text, and never counts for holding an account", async () => {
    const mine = await newSoftware();
    await sentBefore(mine, LINKED, 99);
    await send(mine, LINKED);
    expect((await mine.software.send("/sms", { to: "01711000001", text: "I will kill you" })).status).toBe(422);
    await backgroundDone();
    expect(countSms(mine.phone)).toBe(1);
    expect((await mine.browser.read("/safety/warning")).body.data).toMatchObject({ held: false, warning: { text: "I will kill you" } });
  });

  it("is not counted for a test key", async () => {
    const mine = await newSoftware("TEST");
    await sentBefore(mine, LINKED, 99);
    await send(mine, LINKED);
    expect(await flags(mine)).toEqual([]);
  });
});
