import { useEffect, useMemo } from "react";
import {
  createFileRoute,
  redirect,
  useMatches,
  useNavigate,
  useRouterState,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { cn } from "cn";
import { AppUnreachable } from "#/components/apps/AppLayout";
import { HrView } from "#/components/apps/hr/HrView";
import { parseSearch as parseDiagramSearch } from "#/components/apps/hr/search";
import { HzView } from "#/components/apps/hz/HzView";
import {
  parseLabSearch as parseKeplerSearch,
  SEARCH_KEYS as KEPLER_KEYS,
} from "#/components/apps/kepler/lab";
import { KeplerView } from "#/components/apps/kepler/KeplerView";
import {
  parseLabSearch as parseMagnitudesSearch,
  SEARCH_KEYS as MAGNITUDES_KEYS,
} from "#/components/apps/magnitudes/lab";
import { MagnitudesView } from "#/components/apps/magnitudes/MagnitudesView";
import {
  parseLabSearch as parsePlanetsSearch,
  SEARCH_KEYS as PLANETS_KEYS,
} from "#/components/apps/planets/lab";
import { PlanetsView } from "#/components/apps/planets/PlanetsView";
import { parseLabSearch as parseZoneSearch } from "#/components/apps/hz/lab";
import { parseLabSearch as parseScaleSearch } from "#/components/apps/scale/lab";
import { PROTOTYPE_CHAIN, PROTOTYPE_SCENES, sceneIndexOf } from "#/components/apps/scale/prototype";
import { ScaleView } from "#/components/apps/scale/ScaleView";
import { parseLabSearch as parseStarSizeSearch } from "#/components/apps/star-size/lab";
import { STARS } from "#/components/apps/star-size/rows";
import { StarSizeView } from "#/components/apps/star-size/StarSizeView";
import { withZoneView } from "#/components/apps/system/search";
import { SystemView } from "#/components/apps/system/SystemView";
import { AppPage, PageBody } from "#/components/apps/viewport/Viewport";
import { AssignmentProvider, type AssignedRun } from "#/components/labs/assignment";
import { stepAt } from "#/components/labs/engine";
import { ActivitySteps } from "#/components/labs/LabActivity";
import { PageAnchor, type PageLink } from "#/components/labs/LabStep";
import { readSaved, runKey } from "#/components/labs/saved";
import { LabCard } from "#/components/labs/shell/LabCard";
import { labShellOf, type LabShellInfo } from "#/components/labs/shell/route";
import { useAnswers } from "#/components/labs/useAnswers";
import { codeOf, writtenCode } from "#/lib/assignment-codes";
import { identifierOf } from "#/lib/identifiers";
import {
  activityOf,
  labOf,
  labPage,
  reportSource,
  stepLink,
  stepUrl,
  type Lab,
  type LabActivity,
} from "#/lib/labs";
import { appImage } from "#/lib/share-images";
import { SITE_ORIGIN, pageHead, siteUrl } from "#/lib/site";
import { CLASSROOM_CRUMB, breadcrumbs, learningResource } from "#/lib/structured-data";
import { saveAnswer } from "#/server/classroom";
import { viewChart } from "#/server/habitable-zone";
import { viewDiagram } from "#/server/hr";
import { viewKepler } from "#/server/kepler";
import { viewMagnitudes } from "#/server/magnitudes";
import { viewPlanets } from "#/server/planets";
import { viewChain, viewNeighbors } from "#/server/scale";
import { viewSystem } from "#/server/system";
import { LINK } from "#/components/ui/looks";

type SearchValue = string | number | boolean;

/**
 * The instrument's state, as its own parser reads it once the lab is known, and which step
 * of the activity is shown. The route can't see its params when it reads its search, so it
 * keeps every key any instrument uses, as plain values, and each instrument parses its own
 * (the H–R diagram's `sel` and the chart's are different boxes).
 */
interface LabSearch {
  /** The step, from 1; left out for the first. One past the last is the report. */
  step?: number;
  /**
   * The assignment it's being done for: its link's code, as written there (/a/<code>). Every
   * link within the activity keeps it. Without one, the lab is done alone and sends nothing.
   */
  a?: string;
  [key: string]: SearchValue | undefined;
}

/**
 * The keys of each instrument's state: the H–R diagram's, the habitable zone's, the scale's, the
 * star sizes', and those the newer instruments name in their own lab interfaces (kepler,
 * magnitudes, planets). Two instruments may share a key: each parses only its own.
 */
const SEARCH_KEYS = [
  // The H–R diagram and the habitable zone: what is searched, and the selected box.
  "q",
  "sel",
  // The H–R diagram.
  "d",
  "poe",
  "eye",
  "regions",
  "radii",
  "bright",
  // The habitable zone chart.
  "sizes",
  "calcr",
  "calc",
  "method",
  "ly",
  "masses",
  // The habitable zone's system view.
  "view",
  "compare",
  "zone",
  "sun",
  "star",
  // The scale of the universe: its scene's id.
  "scene",
  // Stars' sizes: the row of stars, what it shows of them, and what it shows once answered.
  "row",
  "show",
  "after",
  ...KEPLER_KEYS,
  ...MAGNITUDES_KEYS,
  ...PLANETS_KEYS,
].filter((key, at, all) => all.indexOf(key) === at);

function stepOf(raw: unknown) {
  const step = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  return Number.isInteger(step) && step > 1 && step <= 99 ? step : undefined;
}

/** A search value as a string: the router parses search values as JSON, so ?q=31 is a number. */
function text(raw: unknown) {
  return typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
}

/** The system the habitable zone's system view opens on when a step names none. */
const SYSTEM_DEFAULT = "Sun";

/**
 * The instruments whose activities run in the labs' frame (routes/_lab.tsx), with no site
 * header or footer. The H–R lab's still run in its diagram's card, on the site's page:
 * its route gives no `labShell`, so the layout and the root leave it as it was.
 */
const IN_FRAME: ReadonlySet<Lab["instrument"]> = new Set([
  "habitable-zone",
  "scale",
  "star-size",
  "kepler",
  "magnitudes",
  "planets",
]);

/** Where leaving an activity goes: its lab's page, or the link it was assigned by. */
function exitOf(lab: Lab, code: string | null): PageLink {
  return code ? { to: "/a/$code", params: { code } } : labPage(lab);
}

/** What the frame shows of an activity: its name, and the way out. */
function shellOf(lab: Lab, activity: LabActivity, code: string | null): LabShellInfo {
  return { title: activity.title, exit: { link: exitOf(lab, code), label: lab.title } };
}

/** A step's page, with the assignment it's being done for. */
function assignedStep(lab: Lab, activity: LabActivity, index: number, code: string | null) {
  const link = stepLink(lab, activity, index);
  return code ? { ...link, search: { ...link.search, a: code } } : link;
}

// An activity of a lab, run on the lab's instrument, which this page hands it to. The
// address is the lab, the activity, its step, and the instrument as the step set it or the
// student has since changed it. The lab's `instrument` chooses the loader and the view: the
// H–R diagram (components/apps/hr/), the habitable zone's chart (components/apps/hz/) and,
// for a step whose state says `view: "system"`, the system viewer on one system, the scale of
// the universe (components/apps/scale/), or stars' sizes (components/apps/star-size/). An
// unknown lab goes to /labs, an unknown activity to its lab.
//
// The page is in the labs' layout (routes/_lab.tsx). The other labs' activities run in
// its frame, the whole window, with the steps and the step's card over the instrument
// (components/labs/LabActivity.tsx), or its words over the drawing itself, for stars' sizes
// (components/labs/LabHeadline.tsx). The H–R lab's aren't moved yet (IN_FRAME).
export const Route = createFileRoute("/_lab/labs/$lab/$activity")({
  validateSearch: (search: Record<string, unknown>): LabSearch => {
    const kept: LabSearch = {};
    for (const key of SEARCH_KEYS) {
      const value = search[key];
      if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
        kept[key] = value;
      }
    }
    const step = stepOf(search.step);
    if (step !== undefined) kept.step = step;
    const code = codeOf(text(search.a));
    if (code) kept.a = writtenCode(code);
    return kept;
  },
  beforeLoad: ({ params, search }) => {
    const lab = labOf(params.lab);
    if (!lab) throw redirect({ to: "/labs" });
    const activity = activityOf(lab, params.activity);
    if (!activity) throw redirect({ to: "/labs/$lab", params: { lab: lab.id } });
    // An address with nothing of the instrument's state, typed or trimmed, opens the step as
    // its own link sets it: on the habitable zone's system view, say, not the chart.
    const index = (search.step ?? 1) - 1;
    const bare = SEARCH_KEYS.every((key) => search[key] === undefined);
    if (bare && Object.keys(stepAt(activity, index).state).length > 0) {
      throw redirect({
        to: "/labs/$lab/$activity",
        params: { lab: lab.id, activity: activity.id },
        search: assignedStep(lab, activity, index, search.a ?? null).search as LabSearch,
        replace: true,
      });
    }
    return IN_FRAME.has(lab.instrument)
      ? { labShell: shellOf(lab, activity, search.a ?? null) }
      : {};
  },
  // As on the instruments' own pages, only what is searched is loaded on the server, and for
  // the habitable zone which of its views shows.
  loaderDeps: ({ search }) => ({ q: text(search.q), view: search.view === "system" }),
  loader: async ({ params, deps }) => {
    const lab = labOf(params.lab);
    if (lab?.instrument === "habitable-zone") {
      if (deps.view) {
        return {
          kind: "system" as const,
          view: await viewSystem({ data: deps.q || SYSTEM_DEFAULT }),
        };
      }
      return {
        kind: "chart" as const,
        result: await viewChart({ data: { q: deps.q && identifierOf(deps.q) } }),
      };
    }
    if (lab?.instrument === "scale") {
      const [chain, neighbors] = await Promise.all([
        viewChain({ data: PROTOTYPE_CHAIN }),
        viewNeighbors(),
      ]);
      return { kind: "scale" as const, chain, neighbors };
    }
    if (lab?.instrument === "star-size") {
      const { sides } = await viewChain({ data: { bodies: [...STARS] } });
      return { kind: "star-size" as const, sides };
    }
    // The newer instruments each load what they draw with one server function of their own,
    // given what the address's `q` names.
    if (lab?.instrument === "kepler") {
      // Its steps name TRAPPIST-1's planets, so it always draws that system: a `q` typed into
      // the address would put another system under them.
      return { kind: "kepler" as const, data: await viewKepler({ data: "" }) };
    }
    if (lab?.instrument === "magnitudes") {
      return { kind: "magnitudes" as const, data: await viewMagnitudes({ data: deps.q }) };
    }
    if (lab?.instrument === "planets") {
      return { kind: "planets" as const, data: await viewPlanets({ data: deps.q }) };
    }
    return {
      kind: "diagram" as const,
      result: await viewDiagram({ data: { q: deps.q && identifierOf(deps.q) } }),
    };
  },
  // A step's pick, a compared planet or a filter changes only the search, which the views
  // read; what was loaded stays.
  shouldReload: false,
  head: ({ params }) => {
    const lab = labOf(params.lab);
    const activity = lab && activityOf(lab, params.activity);
    if (!lab || !activity) return { meta: [{ title: "Activity | Arcosmos" }] };
    // Every step of an activity, and every change a student makes to the instrument, is the
    // activity as its first step opens it.
    const canonical = stepUrl(SITE_ORIGIN, lab, activity, 0);
    return pageHead({
      title: `${activity.title} | ${lab.short} | Arcosmos`,
      description: activity.summary,
      canonical,
      image: appImage(`/apps/${lab.instrument}`),
      structuredData: [
        learningResource({
          name: activity.title,
          description: activity.summary,
          url: canonical,
          minutes: activity.minutes,
        }),
        breadcrumbs([
          CLASSROOM_CRUMB,
          { name: lab.title, url: siteUrl(`/labs/${lab.id}`) },
          { name: activity.title, url: canonical },
        ]),
      ],
    });
  },
  component: ActivityPage,
  errorComponent: ActivityError,
});

/** The activity, done for a class when its address carries an assignment's code. */
function ActivityPage() {
  const params = Route.useParams();
  const code = Route.useSearch({ select: (search) => search.a ?? null });
  const navigate = useNavigate();
  const { lab, activity } = params;
  const run = useMemo(
    (): AssignedRun | null =>
      code
        ? {
            code,
            save: (sitting, step, outcome) =>
              saveAnswer({ data: { sitting, lab, activity, step, outcome } }),
          }
        : null,
    [code, lab, activity],
  );
  // An address copied from someone else's tab, or opened after this one was closed: the
  // student starts from the link, which says what is sent.
  useEffect(() => {
    if (code && !readSaved(runKey(`${lab}/${activity}`, code)).sitting) {
      void navigate({ to: "/a/$code", params: { code }, replace: true });
    }
  }, [code, lab, activity, navigate]);
  return (
    <AssignmentProvider value={run}>
      <ActivityView />
    </AssignmentProvider>
  );
}

function ActivityView() {
  const params = Route.useParams();
  const { step, a, ...search } = Route.useSearch();
  const code = a ?? null;
  const data = Route.useLoaderData();
  const navigate = useNavigate();
  const pending = useRouterState({ select: (s) => s.status === "pending" });
  const lab = labOf(params.lab);
  const activity = lab && activityOf(lab, params.activity);
  if (!lab || !activity) return null;

  const index = (step ?? 1) - 1;
  const change = (next: (now: LabSearch) => LabSearch) =>
    void navigate({
      to: "/labs/$lab/$activity",
      params: { lab: lab.id, activity: activity.id },
      search: next,
      replace: true,
      resetScroll: false,
    });
  const shared = {
    id: lab.id,
    index,
    link: (at: number) => assignedStep(lab, activity, at, code),
    exit: exitOf(lab, code),
    source: reportSource(lab, activity),
  };

  /** Goes to a step, from a drawing's keys. */
  const toStep = (at: number) =>
    void navigate({
      to: "/labs/$lab/$activity",
      params: { lab: lab.id, activity: activity.id },
      search: shared.link(at).search as LabSearch,
    });

  if (lab.instrument === "hr" && data.kind === "diagram") {
    const own = lab.activities.find((a) => a.id === activity.id);
    if (!own) return null;
    return (
      <HrView
        search={parseDiagramSearch(search)}
        onSearch={(patch) => change((now) => ({ ...now, ...patch }))}
        result={data.result}
        pending={pending}
        // The diagram's examples lead to its own page, out of the activity.
        examples={[]}
        lab={{ ...shared, activity: own }}
      />
    );
  }

  if (lab.instrument === "habitable-zone") {
    const own = lab.activities.find((a) => a.id === activity.id);
    if (!own) return null;
    const state = parseZoneSearch(search);
    if (data.kind === "chart") {
      return (
        <HzView
          search={state}
          onSearch={(patch) => change((now) => ({ ...now, ...patch }))}
          result={data.result}
          pending={pending}
          examples={[]}
          lab={{ ...shared, activity: own }}
        />
      );
    }
    if (data.kind === "system") {
      const query = state.q ?? SYSTEM_DEFAULT;
      const { origin, system, solutions } = data.view;
      if ("error" in system) {
        return (
          <LabSystemProblem
            query={query}
            message={system.error.message}
            lab={lab}
            activity={activity}
            index={index}
            link={shared.link}
          />
        );
      }
      return (
        <SystemView
          q={state.q}
          query={query}
          origin={origin}
          body={system}
          solutions={solutions}
          compare={state.compare}
          onCompare={(name) => change((now) => ({ ...now, compare: name }))}
          pending={pending}
          // The viewer's examples lead to its own page, out of the activity.
          examples={[]}
          zoneView={state}
          onZoneView={(view) => change((now) => withZoneView(now, view))}
          // A new system: nothing of the last one stays compared.
          onSearch={(q) => change((now) => ({ ...now, q, compare: undefined }))}
          lab={{ ...shared, activity: own }}
        />
      );
    }
  }

  if (lab.instrument === "scale" && data.kind === "scale") {
    const own = lab.activities.find((a) => a.id === activity.id);
    if (!own) return null;
    return (
      <ScaleView
        chain={data.chain}
        neighbors={data.neighbors}
        scenes={PROTOTYPE_SCENES}
        scene={sceneIndexOf(parseScaleSearch(search).scene)}
        link={shared.link}
        onScene={toStep}
        lab={{ ...shared, activity: own }}
      />
    );
  }

  if (lab.instrument === "star-size" && data.kind === "star-size") {
    const own = lab.activities.find((a) => a.id === activity.id);
    if (!own) return null;
    return (
      <StarSizeView
        sides={data.sides}
        state={parseStarSizeSearch(search)}
        lab={{ ...shared, activity: own }}
        onStep={toStep}
      />
    );
  }

  /** Changes the instrument's state in place, as a student's change on it does. */
  const onState = (patch: Record<string, SearchValue | undefined>) =>
    change((now) => ({ ...now, ...patch }));

  if (lab.instrument === "kepler" && data.kind === "kepler") {
    const own = lab.activities.find((a) => a.id === activity.id);
    if (!own) return null;
    return (
      <KeplerView
        data={data.data}
        state={parseKeplerSearch(search)}
        lab={{ ...shared, activity: own }}
        onStep={toStep}
        onState={onState}
      />
    );
  }

  if (lab.instrument === "magnitudes" && data.kind === "magnitudes") {
    const own = lab.activities.find((a) => a.id === activity.id);
    if (!own) return null;
    return (
      <MagnitudesView
        data={data.data}
        state={parseMagnitudesSearch(search)}
        lab={{ ...shared, activity: own }}
        onStep={toStep}
        onState={onState}
      />
    );
  }

  if (lab.instrument === "planets" && data.kind === "planets") {
    const own = lab.activities.find((a) => a.id === activity.id);
    if (!own) return null;
    return (
      <PlanetsView
        data={data.data}
        state={parsePlanetsSearch(search)}
        lab={{ ...shared, activity: own }}
        onStep={toStep}
        onState={onState}
      />
    );
  }
  return null;
}

/**
 * A system the student searched for that can't be drawn, with the way back to the step, in
 * the labs' frame. The system viewer's own page would offer its examples and suggestions,
 * which lead out of the activity.
 */
function LabSystemProblem({
  query,
  message,
  lab,
  activity,
  index,
  link,
}: {
  query: string;
  message: string;
  lab: Lab;
  activity: LabActivity;
  index: number;
  link: (index: number) => PageLink;
}) {
  const answers = useAnswers(`${lab.id}/${activity.id}`);
  return (
    <>
      <ActivitySteps activity={activity} index={index} answers={answers} link={link} />
      <LabCard
        label={`No system to draw for “${query}”`}
        eyebrow={activity.title}
        place="top-right"
      >
        <h2 className="text-lg leading-snug font-semibold">No system to draw for “{query}”</h2>
        <p className="text-sm leading-relaxed text-muted-foreground">{message}</p>
        <PageAnchor link={link(index)} className={cn(LINK, "text-sm font-semibold")}>
          Back to step {index + 1} of “{activity.title}”
        </PageAnchor>
      </LabCard>
    </>
  );
}

function ActivityError({ error }: ErrorComponentProps) {
  console.error(error);
  const lab = labOf(Route.useParams().lab);
  // In the labs' frame, a card says so; else the site's page.
  const inFrame = useMatches({ select: (matches) => labShellOf(matches) !== null });
  if (inFrame) {
    return (
      <LabCard label="The lab didn't load" place="top-right">
        <AppUnreachable app={lab?.short ?? "Lab"} />
      </LabCard>
    );
  }
  return (
    <AppPage>
      <PageBody>
        <AppUnreachable app={lab?.short ?? "Lab"} />
      </PageBody>
    </AppPage>
  );
}
