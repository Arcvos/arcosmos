import { describe, expect, it } from "vite-plus/test";
import { counted, distanceWords, headingLead, inProse, listInProse, lookupHead } from "./head-text";

describe("headingLead", () => {
  it("runs an eyebrow that leads into the title straight on", () => {
    expect(headingLead("Stellar neighborhood of")).toBe("Stellar neighborhood of ");
    expect(headingLead("Gaia DR4 around")).toBe("Gaia DR4 around ");
    expect(headingLead("Planets of")).toBe("Planets of ");
  });

  it("sets any other off with a colon", () => {
    expect(headingLead("Star size comparison")).toBe("Star size comparison: ");
    expect(headingLead("Object lookup")).toBe("Object lookup: ");
  });
});

describe("counted", () => {
  it("writes the noun singular for one and plural for the rest", () => {
    expect(counted(1, "planet")).toBe("1 planet");
    expect(counted(7, "planet")).toBe("7 planets");
    expect(counted(0, "star")).toBe("0 stars");
    expect(counted(1, "star with planets", "stars with planets")).toBe("1 star with planets");
  });

  it("groups thousands", () => {
    expect(counted(12345, "star")).toBe("12,345 stars");
  });
});

describe("listInProse", () => {
  it('joins names as a sentence does, the last with "and"', () => {
    expect(listInProse([])).toBe("");
    expect(listInProse(["Sirius"])).toBe("Sirius");
    expect(listInProse(["Sirius", "Vega"])).toBe("Sirius and Vega");
    expect(listInProse(["Sirius", "Canopus", "Vega"])).toBe("Sirius, Canopus and Vega");
  });
});

describe("inProse", () => {
  it("gives the Sun its article", () => {
    expect(inProse("Sun")).toBe("the Sun");
    expect(inProse("Sun", true)).toBe("The Sun");
    expect(inProse("Betelgeuse", true)).toBe("Betelgeuse");
  });
});

describe("distanceWords", () => {
  it("writes the apps' units out", () => {
    expect(distanceWords("20 ly")).toBe("20 light-years");
    expect(distanceWords("1 ly")).toBe("1 light-year");
    expect(distanceWords("3.5 pc")).toBe("3.5 parsecs");
  });

  it("leaves anything else as it was written", () => {
    expect(distanceWords("all")).toBe("all");
    expect(distanceWords("2 au")).toBe("2 au");
  });
});

describe("lookupHead", () => {
  it("titles a star for its size, distance and temperature", () => {
    expect(lookupHead("Betelgeuse", "star").title).toBe(
      "Betelgeuse: size, distance and temperature",
    );
  });

  it("titles a planet for its size, mass and orbit", () => {
    expect(lookupHead("TRAPPIST-1 e", "planet").title).toBe("TRAPPIST-1 e: size, mass and orbit");
  });

  it("promises no size for an object that may have none", () => {
    expect(lookupHead("M 87", "galaxy").title).toBe("M 87: position, type and catalog data");
    expect(lookupHead("Somewhere", null).title).toBe("Somewhere: position, type and catalog data");
  });
});
