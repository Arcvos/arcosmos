// The labs this copy of the site offers (/labs): each is activities on one of the site's
// instruments. Lab content is what's sold, so it lives in a private repo, checked out at
// frontend/private/. Each lab is a folder there, labs/<id>/, found here by its lab.ts. A
// clone of the public repo has no such folder, so it has no labs, and everything still builds.
//
// A lab's folder holds:
// - lab.ts, exporting LAB: the lab, its activities and what its pages say. It goes to the
//   browser, so it must not import keys.ts.
// - its card's picture, imported by lab.ts (scripts/build-lab-cards.mjs there draws it).
// - keys.ts, exporting keyTo: the instructor's keys. Only server/labs.ts reaches it.
//
// Labs still being built are listed in upcoming/upcoming.ts there, as a card each (UPCOMING).
import type { HrActivity } from "#/components/apps/hr/lab";
import type { HzActivity } from "#/components/apps/hz/lab";
import type { KeplerActivity } from "#/components/apps/kepler/lab";
import type { MagnitudesActivity } from "#/components/apps/magnitudes/lab";
import type { PlanetsActivity } from "#/components/apps/planets/lab";
import type { ScaleActivity } from "#/components/apps/scale/lab";
import type { StarSizeActivity } from "#/components/apps/star-size/lab";
import { stepAt, type Activity } from "#/components/labs/engine";
import { labsOriginOf } from "./hosts";
import type { LabImage } from "#/components/labs/LabCard";
import type { PageLink } from "#/components/labs/LabStep";
import type { ReportSource } from "#/components/labs/report";

/** A point on a lab's page: a short title and a few sentences. */
export interface LabPoint {
  title: string;
  text: string;
}

/** Any lab's activity, whatever its instrument: what the pages, links and reports need of it. */
export type LabActivity = Activity<never, object>;

/**
 * The instrument a lab's activities run on, with its activities: the H–R diagram
 * (components/apps/hr/lab.ts), the habitable zone's chart and system view
 * (components/apps/hz/lab.ts), the scale of the universe (components/apps/scale/lab.ts),
 * stars as wide as they look from Earth (components/apps/star-size/lab.ts), planets' orbits
 * (components/apps/kepler/lab.ts), stars by how bright they look and how far away they are
 * (components/apps/magnitudes/lab.ts), or exoplanets by their masses and sizes
 * (components/apps/planets/lab.ts).
 * Each has a lab interface, and a branch in the activity's route.
 */
export type LabInstrument =
  | { instrument: "hr"; activities: HrActivity[] }
  | { instrument: "habitable-zone"; activities: HzActivity[] }
  | { instrument: "scale"; activities: ScaleActivity[] }
  | { instrument: "star-size"; activities: StarSizeActivity[] }
  | { instrument: "kepler"; activities: KeplerActivity[] }
  | { instrument: "magnitudes"; activities: MagnitudesActivity[] }
  | { instrument: "planets"; activities: PlanetsActivity[] };

/** A lab, as its lab.ts gives it. */
export type Lab = LabInstrument & {
  /**
   * Still being built: offered only under `vp dev` (and in tests), where it takes its
   * upcoming card's place. The deployed site shows that card, and has no page for the lab.
   */
  draft?: boolean;
  /** Its folder's name: its pages' path segment, and with an activity's id its saved answers' name. */
  id: string;
  title: string;
  /** As its pages' titles and its reports name it: "H–R diagram lab". */
  short: string;
  summary: string;
  /** Its card's picture on /labs: its instrument as the lab uses it, imported from its folder. */
  image: LabImage;
  textbook: string;
  /** The lab page's description, for search engines and link previews. */
  description: string;
  /** A sentence under the summary on the lab's page. */
  note: string;
  /** The lab page's sections after its activities, each a few points. */
  sections: { title: string; points: LabPoint[] }[];
  /** The instrument on its own, free for anyone: its page, and the words of the link to it. */
  alone: { to: string; label: string };
  /** What a report says of the lab: a sentence after the activity's summary, and its footer. */
  report: { about: (activity: LabActivity) => string; data: string };
};

const found = import.meta.glob<{ LAB: Lab }>("../../private/labs/*/lab.ts", { eager: true });

/** Every lab this copy offers, by id: the drafts only in development. */
export const LABS: Lab[] = Object.values(found)
  .map(({ LAB }) => LAB)
  .filter((lab) => !lab.draft || import.meta.env.DEV)
  .sort((a, b) => a.id.localeCompare(b.id));

/** The folder each lab was found in, by its lab.ts's path: a lab's id must be its folder's name. */
export const LAB_FOLDERS = Object.fromEntries(
  Object.entries(found).map(([path, { LAB }]) => [LAB.id, path.split("/").at(-2)]),
);

/** A lab still being built, shown on /labs as coming soon: its card, and no page yet. */
export interface UpcomingLab {
  id: string;
  title: string;
  summary: string;
  image: LabImage;
  textbook: string;
}

const upcoming = import.meta.glob<{ UPCOMING: UpcomingLab[] }>(
  "../../private/upcoming/upcoming.ts",
  { eager: true },
);

/** The labs this copy is building, in the order its list gives, less any it offers already. */
export const UPCOMING: UpcomingLab[] = Object.values(upcoming)
  .flatMap((file) => file.UPCOMING)
  .filter(({ id }) => !LABS.some((lab) => lab.id === id));

/** The pilot page's video (routes/labs/pilot.tsx): a lab done by a student, then its results. */
export interface PilotVideo {
  src: string;
  poster: string;
  /** What it shows and says, a line for each part: it has no sound. */
  transcript: string[];
}

const pilot = import.meta.glob<{ VIDEO: PilotVideo }>("../../private/pilot/pilot.ts", {
  eager: true,
});

/** Null where this copy has none. */
export const PILOT_VIDEO: PilotVideo | null = Object.values(pilot)[0]?.VIDEO ?? null;

export function labOf(id: string | undefined) {
  return LABS.find((lab) => lab.id === id) ?? null;
}

export function activityOf(lab: Lab, id: string | undefined): LabActivity | null {
  const activities: LabActivity[] = lab.activities;
  return activities.find((activity) => activity.id === id) ?? null;
}

/** The lab's own page. */
export function labPage(lab: Lab): PageLink {
  return { to: "/labs/$lab", params: { lab: lab.id } };
}

/**
 * The page of an activity's step: the instrument as the step opens it, and nothing left from
 * the step before. One past the last step is the report, over the last step's instrument.
 */
export function stepLink(lab: Lab, activity: LabActivity, index: number): PageLink {
  const at = stepAt(activity, index);
  return {
    to: "/labs/$lab/$activity",
    params: { lab: lab.id, activity: activity.id },
    search: { ...at.state, ...(at.param !== undefined && { step: at.param }) },
  };
}

/**
 * The same page as an address, for a report: what it opens shows what the student saw. On
 * the labs' host, beside `origin` (lib/hosts.ts), at its short address.
 */
export function stepUrl(origin: string, lab: Lab, activity: LabActivity, index: number) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(stepLink(lab, activity, index).search ?? {})) {
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      params.set(name, String(value));
    }
  }
  const query = params.toString().replaceAll("+", "%20");
  return `${labsOriginOf(origin)}/${lab.id}/${activity.id}${query ? `?${query}` : ""}`;
}

/** What a report of one of the lab's activities says of the lab. Made in the browser. */
export function reportSource(lab: Lab, activity: LabActivity): ReportSource {
  return {
    lab: lab.short,
    about: lab.report.about(activity),
    data: lab.report.data,
    stepUrl: (index) => stepUrl(window.location.origin, lab, activity, index),
  };
}
