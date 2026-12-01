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
import { HR_LAB, activityOf } from "#/labs/hr/activities";
import { LAB_PAGE, reportSource, stepLink } from "#/labs/hr/links";
import { identifierOf } from "#/lib/identifiers";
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

// An activity of the H-R diagram lab, run on the diagram (components/apps/hr/), which this
// page hands it to. The address is the activity, its step, and the diagram as the step set
// it or the student has since changed it.
export const Route = createFileRoute("/labs/hr/$activity")({
  validateSearch: (search: Record<string, unknown>): LabSearch => {
    const step = stepOf(search.step);
    return { ...parseSearch(search), ...(step !== undefined && { step }) };
  },
  beforeLoad: ({ params }) => {
    if (!activityOf(params.activity)) throw redirect({ to: "/labs/hr" });
  },
  // As on the diagram's own page, only a searched star is loaded on the server.
  loaderDeps: ({ search }) => ({ q: search.q }),
  loader: ({ deps }) => viewDiagram({ data: { q: deps.q && identifierOf(deps.q) } }),
  head: ({ params }) => {
    const activity = activityOf(params.activity);
    return {
      meta: [
        { title: `${activity?.title ?? "Activity"} | H–R diagram lab | Arcosmos` },
        ...(activity ? [{ name: "description", content: activity.summary }] : []),
      ],
    };
  },
  component: ActivityPage,
  errorComponent: ActivityError,
});

function ActivityPage() {
  const { activity: id } = Route.useParams();
  const { step, ...diagram } = Route.useSearch();
  const result = Route.useLoaderData();
  const navigate = useNavigate();
  const pending = useRouterState({ select: (s) => s.status === "pending" });
  const activity = activityOf(id);
  if (!activity) return null;
  return (
    <HrView
      search={diagram}
      onSearch={(patch) =>
        void navigate({
          to: "/labs/hr/$activity",
          params: { activity: id },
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
        id: HR_LAB.id,
        activity,
        index: (step ?? 1) - 1,
        link: (index) => stepLink(activity, index),
        exit: LAB_PAGE,
        source: reportSource(activity),
      }}
    />
  );
}

function ActivityError({ error }: ErrorComponentProps) {
  console.error(error);
  return (
    <AppPage>
      <PageBody>
        <AppUnreachable app="H–R diagram lab" />
      </PageBody>
    </AppPage>
  );
}
