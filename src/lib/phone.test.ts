import { describe, expect, it } from "vitest";
import {
  formatPhoneDisplay,
  isPlaceholderProfileName,
  normalizePhoneDigits,
  phoneToAuthEmail,
  userContactLabel,
} from "./phone";

describe("phone utilities", () => {
  it("normalizes Brazilian numbers with or without formatting and country code", () => {
    expect(normalizePhoneDigits("(11) 99999-8888")).toBe("5511999998888");
    expect(normalizePhoneDigits("11999998888")).toBe("5511999998888");
    expect(normalizePhoneDigits("011 99999-8888")).toBe("5511999998888");
    expect(normalizePhoneDigits("5511999998888")).toBe("5511999998888");
    expect(normalizePhoneDigits("+55 (11) 99999-8888")).toBe("5511999998888");
    expect(normalizePhoneDigits("1133334444")).toBe("551133334444");
  });

  it("supports explicit international numbers starting with +", () => {
    expect(normalizePhoneDigits("+1 (415) 555-0199")).toBe("14155550199");
  });

  it("rejects invalid phone numbers", () => {
    expect(normalizePhoneDigits("")).toBeNull();
    expect(normalizePhoneDigits("12345")).toBeNull();
    expect(normalizePhoneDigits("00999998888")).toBeNull();
    expect(normalizePhoneDigits("+5500999998888")).toBeNull();
  });

  it("builds the synthetic auth email and formats display labels", () => {
    expect(phoneToAuthEmail("(11) 99999-8888")).toBe("5511999998888@celular.choranopix.app");
    expect(formatPhoneDisplay("5511999998888@celular.choranopix.app")).toBe("(11) 99999-8888");
    expect(formatPhoneDisplay("+551133334444")).toBe("(11) 3333-4444");
    expect(userContactLabel({ email: "5511999998888@celular.choranopix.app" })).toBe(
      "(11) 99999-8888",
    );
    expect(userContactLabel({ phone: "5511999998888" })).toBe("(11) 99999-8888");
    expect(userContactLabel({ email: "admin@exemplo.com" })).toBe("admin@exemplo.com");
  });

  it("detects placeholder profile names", () => {
    expect(isPlaceholderProfileName("5551998786676")).toBe(true);
    expect(isPlaceholderProfileName("Membro")).toBe(true);
    expect(isPlaceholderProfileName("")).toBe(true);
    expect(isPlaceholderProfileName("Felipe")).toBe(false);
  });
});
