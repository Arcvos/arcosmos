import { describe, expect, it } from "vite-plus/test";
import type { HrActivity } from "#/components/apps/hr/lab";
import { parseSearch } from "#/components/apps/hr/search";
import { stepAt } from "#/components/labs/engine";
import { RESERVED_ON_LABS } from "./hosts";
import { LAB_IDS } from "./lab-ids";
import {
  LAB_FOLDERS,
  LABS,
  activityOf,
  labOf,
  labPage,
  reportSource,
  stepLink,
  stepUrl,
  type Lab,
} from "./labs";

// The labs themselves are in a private repo's checkout, so these tests hold the registry to
// whatever labs are there, none included, and its helpers to a lab of their own.

const ACTIVITY: HrActivity = {
  id: "test-activity",
  title: "A test",
  summary: "Nothing to find out.",
  sections: "18.4",
  minutes: 5,
  steps: [
    {
      id: "near",
      title: "Near",
      prompt: ["Look."],
      state: { d: 25, bright: false },
      question: { kind: "text", ask: "What do you see?" },
      explain: "Stars.",
    },
    {
      id: "all",
      title: "All",
      prompt: ["Look again."],
      state: {},
      question: { kind: "choice", ask: "More?", options: ["Yes", "No"], answer: 0 },
      explain: "More stars.",
    },
  ],
};

const LAB: Lab = {
  id: "test-lab",
  instrument: "hr",
  title: "A test lab",
  short: "Test lab",
  summary: "For the tests.",
  image: { src: "/test-lab.webp", alt: "A test picture." },
  textbook: "None",
  description: "For the tests.",
  note: "",
  sections: [],
  alone: { to: "/apps/hr", label: "The diagram" },
  activities: [ACTIVITY],
  report: { about: (a) => `About ${a.id}.`, data: "No data." },
};

describe("the lab registry", () => {
  it("finds each lab in a folder named for its id, once", () => {
    for (const lab of LABS) expect(LAB_FOLDERS[lab.id]).toBe(lab.id);
    expect(new Set(LABS.map((lab) => lab.id)).size).toBe(LABS.length);
    expect(LAB_IDS).toEqual(LABS.map((lab) => lab.id));
  });

  it("gives each lab's activities ids of their own, fit for a path", () => {
    for (const lab of LABS) {
      expect(lab.id).toMatch(/^[a-z0-9-]{1,40}$/);
      for (const activity of lab.activities) expect(activity.id).toMatch(/^[a-z0-9-]{1,40}$/);
      expect(new Set(lab.activities.map((a) => a.id)).size).toBe(lab.activities.length);
    }
  });

  it("finds labs and activities by id", () => {
    for (const lab of LABS) expect(labOf(lab.id)).toBe(lab);
    expect(labOf("nothing")).toBeNull();
    expect(labOf(undefined)).toBeNull();
    expect(activityOf(LAB, "test-activity")).toBe(ACTIVITY);
    expect(activityOf(LAB, "nothing")).toBeNull();
  });
});

describe("a lab's id", () => {
  it("is never a part of the labs' host's addresses that names something else", () => {
    for (const id of LAB_IDS) expect(RESERVED_ON_LABS, id).not.toContain(id);
    for (const lab of LABS) expect(RESERVED_ON_LABS, lab.id).not.toContain(lab.id);
  });
});

describe("a lab's links", () => {
  it("lead to the lab's page", () => {
    expect(labPage(LAB)).toEqual({ to: "/labs/$lab", params: { lab: "test-lab" } });
  });

  it("put each step's whole instrument in a link that it reads back unchanged", () => {
    for (let i = 0; i <= ACTIVITY.steps.length; i++) {
      const link = stepLink(LAB, ACTIVITY, i);
      expect(link.to).toBe("/labs/$lab/$activity");
      expect(link.params).toEqual({ lab: "test-lab", activity: "test-activity" });
      const { step, ...diagram } = link.search as { step?: number };
      expect(step).toBe(i === 0 ? undefined : i + 1);
      expect(parseSearch(diagram)).toEqual(stepAt(ACTIVITY, i).state);
    }
    // Nothing of one step's instrument is left in the next.
    expect(stepLink(LAB, ACTIVITY, 1).search).not.toHaveProperty("d");
  });

  it("give each step an address for the report, on the labs' host", () => {
    for (const origin of ["https://arcosmos.space", "https://labs.arcosmos.space"]) {
      expect(stepUrl(origin, LAB, ACTIVITY, 1)).toBe(
        "https://labs.arcosmos.space/test-lab/test-activity?step=2",
      );
    }
    const url = new URL(stepUrl("http://labs.localhost:3000", LAB, ACTIVITY, 0));
    expect(url.origin).toBe("http://labs.localhost:3000");
    expect(url.pathname).toBe("/test-lab/test-activity");
    expect(url.searchParams.get("d")).toBe("25");
    expect(url.searchParams.get("bright")).toBe("false");
    expect(url.searchParams.get("step")).toBeNull();
  });

  it("say in a report what the lab is", () => {
    const source = reportSource(LAB, ACTIVITY);
    expect(source.lab).toBe("Test lab");
    expect(source.about).toBe("About test-activity.");
    expect(source.data).toBe("No data.");
  });
});
