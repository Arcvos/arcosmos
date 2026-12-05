import {
  createFileRoute,
  redirect,
  useNavigate,
  useRouterState,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { AppUnreachable } from "#/components/apps/AppLayout";
import { HrView } from "#/components/apps/hr/HrView";
import { parseSearch, type HrSearch } from "#/components/apps/hr/search";
import { AppPage, PageBody } from "#/components/apps/viewport/Viewport";
import { identifierOf } from "#/lib/identifiers";
import { activityOf, labOf, labPage, reportSource, stepLink, stepUrl } from "#/lib/labs";
import { appImage } from "#/lib/share-images";
import { SITE_ORIGIN, pageHead, siteUrl } from "#/lib/site";
import { CLASSROOM_CRUMB, breadcrumbs, learningResource } from "#/lib/structured-data";
import { viewDiagram } from "#/server/hr";

/** The diagram's own state, and which step of the activity is shown. */
interface LabSearch extends HrSearch {
  /** The step, from 1; left out for the first. One past the last is the report. */
  step?: number;
}

function stepOf(raw: unknown) {
  const step = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  return Number.isInteger(step) && step > 1 && step <= 99 ? step : undefined;
}

// An activity of a lab, run on the lab's instrument, which this page hands it to. The
// address is the lab, the activity, its step, and the instrument as the step set it or the
// student has since changed it. Every lab so far runs on the H–R diagram
// (components/apps/hr/); a lab on another instrument would choose its search, loader and
// view here by `lab.instrument`. An unknown lab goes to /labs, an unknown activity to its lab.
export const Route = createFileRoute("/labs/$lab/$activity")({
  validateSearch: (search: Record<string, unknown>): LabSearch => {
    const step = stepOf(search.step);
    return { ...parseSearch(search), ...(step !== undefined && { step }) };
  },
  beforeLoad: ({ params }) => {
    const lab = labOf(params.lab);
    if (!lab) throw redirect({ to: "/labs" });
    if (!activityOf(lab, params.activity)) {
      throw redirect({ to: "/labs/$lab", params: { lab: lab.id } });
    }
  },
  // As on the diagram's own page, only a searched star is loaded on the server.
  loaderDeps: ({ search }) => ({ q: search.q }),
  loader: ({ deps }) => viewDiagram({ data: { q: deps.q && identifierOf(deps.q) } }),
  head: ({ params }) => {
    const lab = labOf(params.lab);
    const activity = lab && activityOf(lab, params.activity);
    if (!lab || !activity) return { meta: [{ title: "Activity | Arcosmos" }] };
    // Every step of an activity, and every change a student makes to the diagram, is the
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

function ActivityPage() {
  const params = Route.useParams();
  const { step, ...diagram } = Route.useSearch();
  const result = Route.useLoaderData();
  const navigate = useNavigate();
  const pending = useRouterState({ select: (s) => s.status === "pending" });
  const lab = labOf(params.lab);
  const activity = lab && activityOf(lab, params.activity);
  if (!lab || !activity) return null;
  return (
    <HrView
      search={diagram}
      onSearch={(patch) =>
        void navigate({
          to: "/labs/$lab/$activity",
          params: { lab: lab.id, activity: activity.id },
          search: (now) => ({ ...now, ...patch }),
          replace: true,
          resetScroll: false,
        })
      }
      result={result}
      pending={pending}
      // The diagram's examples lead to its own page, out of the activity.
      examples={[]}
      lab={{
        id: lab.id,
        activity,
        index: (step ?? 1) - 1,
        link: (index) => stepLink(lab, activity, index),
        exit: labPage(lab),
        source: reportSource(lab, activity),
      }}
    />
  );
}

function ActivityError({ error }: ErrorComponentProps) {
  console.error(error);
  const lab = labOf(Route.useParams().lab);
  return (
    <AppPage>
      <PageBody>
        <AppUnreachable app={lab?.short ?? "Lab"} />
      </PageBody>
    </AppPage>
  );
}
