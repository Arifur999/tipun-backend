import { expect, it } from "vitest";
import { isOurName } from "./ourName.js";

it.each(["Tipun", "TIPUN support", "the tipun-team", "টিপুন", "টিপুন হেল্প"])("knows our name in %s", (name) => expect(isOurName(name)).toBe(true));
it.each(["Arti Punjabi", "Artipun", "Nusrat Fashion", "নুসরাত ফ্যাশন"])("leaves %s alone", (name) => expect(isOurName(name)).toBe(false));
