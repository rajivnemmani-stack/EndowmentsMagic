import { describe, expect, it } from "vitest";
import { rupeesInWords } from "@/modules/platform/amount-words";

describe("rupeesInWords", () => {
  it("uses lakh and crore", () => {
    expect(rupeesInWords(10116)).toBe("Rupees Ten Thousand One Hundred Sixteen Only");
    expect(rupeesInWords(125000)).toBe("Rupees One Lakh Twenty Five Thousand Only");
    expect(rupeesInWords(23456789.5)).toBe("Rupees Two Crore Thirty Four Lakh Fifty Six Thousand Seven Hundred Eighty Nine and Fifty Paise Only");
    expect(rupeesInWords(0)).toBe("Rupees Zero Only");
  });
});
