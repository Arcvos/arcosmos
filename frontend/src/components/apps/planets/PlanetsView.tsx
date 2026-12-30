import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { CrosshairIcon, FileTextIcon } from "lucide-react";
import { roundToSignificant, roundToUncertainty } from "@arcosmos/astronomy";
import { listInProse } from "#/components/apps/head-text";
import { METHODS } from "#/components/apps/hz/search";
import { CompactUncertainty } from "#/components/apps/parts";
import { StageStatus } from "#/components/apps/viewport/StageStatus";
import { PickSection, Tile, Tiles } from "#/components/apps/viewport/card";
import { asks, settled, stepAt } from "#/components/labs/engine";
import { LabActivity } from "#/components/labs/LabActivity";
import { useAnswers } from "#/components/labs/useAnswers";
import { ToggleButton } from "#/components/ui/controls";
import { Facts, FINE_PRINT, GroupLabel, type Fact } from "#/components/ui/facts";
import { LINK_BUTTON } from "#/components/ui/looks";
import { idPath } from "#/lib/object-paths";
import { objectLink } from "#/lib/object-routes";
import type { viewPlanets } from "#/server/planets";
import {
  EARTH_DENSITY,
  JUPITER,
  JUPITER_MEAN_RADIUS_KM,
  LEFT_OUT,
  LEFT_OUT_WORDS,
  type PlanetFacts,
  type Published,
} from "./data";
import { COMPOSITION_COLORS, MODEL_COLORS } from "./draw";
import {
  baseSituation,
  count,
  isYardstick,
  PICK_TOOL,
  layersOf,
  LAYERS,
  pointOf,
  withStep,
  type Layer,
  type PlanetsLab,
  type PlanetsState,
  type Situation,
} from "./lab";
import { ChartInWords, MarkRinged } from "./InWords";
import { COMPOSITION_LABELS, COMPOSITIONS, MODEL_IDS, MODELS } from "./models";
import { ALL, PlanetsChart, SMALL, YARDSTICKS, type Target } from "./PlanetsChart";
import { fitView, type LogView } from "./plot";

/** What the page's loader gives the instrument (server/planets.ts). */
export type PlanetsData = Awaited<ReturnType<typeof viewPlanets>>;

/** What each layer is called on its switch. */
const LAYER_WORDS: Record<Layer, string> = {
  planets: "Planets",
  density: "Density lines",
  models: "Model curves",
  classes: "Colors by curve",
};

/** Earth's and Jupiter's colors on the chart (draw.ts). */
const EARTH_COLOR = "#6fb7ff";
const JUPITER_COLOR = "#e3b98c";
const PLAIN_COLOR = "rgba(233, 227, 255, 0.78)";

/** How a planet was found, as the archive names the method. */
const methodWords = (method: string | null) =>
  METHODS.find(([key]) => key === method)?.[1].toLowerCase() ?? method;

/** The view a step opens on. */
function homeOf(state: PlanetsState, s: Situation | null): LogView {
  if (state.fit === "yardsticks") return YARDSTICKS;
  if (state.fit === "small") return SMALL;
  if (state.fit === "ringed" && s && s.ringed.length > 0) {
    const points = [...s.ringed, s.earth].map((p) => [p.mass.value, p.radius.value] as const);
    return fitView(points, { margin: 0.25, least: [1.2, 0.7] }) ?? ALL;
  }
  return ALL;
}

/** A value with its published errors as CompactUncertainty takes them. */
function uncertaintyOf({ plus, minus }: Published) {
  return plus === null && minus === null ? null : { kind: "asymmetric" as const, plus, minus };
}

/** A worked-out value rounded to its uncertainty, or to three digits after "≈" without one. */
function roundedText(value: number, error: number | null) {
  if (error !== null && error > 0) {
    const r = roundToUncertainty(value, error);
    if (r) return { value: r.value, extra: `± ${r.error}` };
  }
  return { value: `≈ ${roundToSignificant(value)}`, extra: null };
}

/**
 * The planets instrument in a lab's frame (routes/_lab.tsx), running an activity: every
 * exoplanet with a measured mass and a measured radius on a mass–radius chart, with Earth and
 * Jupiter, and the layers the step draws over them. The step's card holds the question, what
 * the chart shows, and what's picked; a click picks a planet, or, where the step asks for
 * some, marks it.
 */
export function PlanetsView({
  data,
  state,
  lab,
  onState,
}: {
  data: PlanetsData;
  /** The instrument's state, as the step's address sets it. */
  state: PlanetsState;
  lab: PlanetsLab;
  /** Goes to the step at an index, from the drawing's keys. Its arrow keys pan the chart. */
  onStep: (index: number) => void;
  /** Changes the address's state in place, for what the student changes on the instrument. */
  onState: (patch: Record<string, string | number | boolean | undefined>) => void;
}) {
  const { activity } = lab;
  const { index, step } = stepAt(activity, lab.index);
  const stepKey = `${activity.id}:${index}`;
  const answers = useAnswers(`${lab.id}/${activity.id}`);
  const selected = "placed" in data ? data : null;
  const error = "placed" in data ? null : data.error;

  const base = useMemo(() => (selected ? baseSituation(selected) : null), [selected]);
  const compositions = useMemo(() => base?.planets.map((p) => p.composition) ?? null, [base]);
  const { ring, at, mark } = state;
  const stepped = useMemo(() => (base ? withStep(base, { ring, at }) : null), [base, ring, at]);

  // What's picked and marked belongs to the step: the last step's mustn't answer this one's.
  const [pick, setPick] = useState<Target | null>(null);
  const [marked, setMarked] = useState<number[]>([]);
  /** The keys' cursor is out on the chart. */
  const [picking, setPicking] = useState(false);
  const [lastStep, setLastStep] = useState(stepKey);
  if (stepKey !== lastStep) {
    setLastStep(stepKey);
    setPick(null);
    setMarked([]);
    setPicking(false);
  }

  const factsOfTarget = (target: Target | null): PlanetFacts | null => {
    if (!target || !stepped) return null;
    if (target.kind === "earth") return stepped.earth;
    if (target.kind === "jupiter") return stepped.jupiter;
    return stepped.planets[target.index] ?? null;
  };
  const picked = factsOfTarget(pick);
  const situation: Situation | null = stepped && {
    ...stepped,
    picked,
    marked: marked.flatMap((i) => stepped.planets[i] ?? []),
  };

  // The report, one past the last step, shows the last step as answered.
  const answered = step ? !asks(step) || settled(answers.outcomes[step.id]) : true;
  const layers = useMemo(
    () => layersOf({ show: state.show, after: state.after }, answered),
    [state.show, state.after, answered],
  );
  const ringed = useMemo(() => stepped?.ringed.map((p) => p.index) ?? [], [stepped]);
  const markedSet = useMemo(() => new Set(marked), [marked]);
  const madeUp = useMemo(() => {
    const point = pointOf(at);
    return point && { ...point, label: "This planet" };
  }, [at]);
  const home = homeOf(state, stepped);

  const onPick = (target: Target | null) => {
    if (mark && target?.kind === "planet") {
      const i = target.index;
      setMarked((now) => (now.includes(i) ? now.filter((m) => m !== i) : [...now, i]));
    }
    setPick(target);
  };

  const drawing = (
    <>
      <PlanetsChart
        placed={selected?.placed ?? null}
        compositions={compositions}
        layers={layers}
        earthDensity={EARTH_DENSITY}
        earth={{ mass: 1, radius: 1, label: "Earth" }}
        jupiter={{
          mass: stepped?.jupiter.mass.value ?? 0,
          radius: stepped?.jupiter.radius.value ?? 0,
          label: "Jupiter",
        }}
        ringed={ringed}
        marked={markedSet}
        picked={pick}
        madeUp={madeUp}
        home={home}
        picking={picking}
        onPick={onPick}
        onPicking={setPicking}
      />
      {!selected && (
        <StageStatus
          loading="Loading the planets"
          error={error && `The planets didn't load: ${error}`}
        />
      )}
    </>
  );

  const toggleLayer = (layer: Layer) => {
    const now = new Set(layersOf({ show: state.show }, false));
    if (now.has(layer)) now.delete(layer);
    else now.add(layer);
    onState({ show: LAYERS.filter((l) => now.has(l)).join(",") || undefined });
  };

  return (
    <LabActivity
      activity={activity}
      index={index}
      situation={situation}
      situationAt={(state) => base && withStep(base, state)}
      answers={answers}
      link={lab.link}
      source={lab.source}
      tools={{
        [PICK_TOOL]: {
          label: "Pick with the keyboard",
          activeLabel: "Picking with the keyboard…",
          icon: CrosshairIcon,
          active: picking,
          onToggle: () => setPicking((on) => !on),
        },
      }}
      answerWith={
        mark && stepped ? (
          <MarkRinged
            ringed={stepped.ringed}
            marked={markedSet}
            onMark={(p) => onPick({ kind: "planet", index: p.index })}
          />
        ) : undefined
      }
      described={() => <ChartInWords s={situation} layers={layers} />}
      drawing={drawing}
      picked={
        picked && (
          <PickedPlanet
            planet={picked}
            marked={markedSet.has(picked.index)}
            layers={layers}
            onClear={() => setPick(null)}
          />
        )
      }
    >
      {mark && situation && <Marked marked={situation.marked} onClear={() => setMarked([])} />}
      {step?.facts && situation && <Counts s={situation} />}
      {step?.controls && (
        <div role="group" aria-label="What the chart draws" className="flex flex-wrap gap-1.5">
          {LAYERS.map((layer) => (
            <ToggleButton
              key={layer}
              on={layersOf({ show: state.show }, false).has(layer)}
              onClick={() => toggleLayer(layer)}
            >
              {LAYER_WORDS[layer]}
            </ToggleButton>
          ))}
        </div>
      )}
      <Legend
        layers={layers}
        madeUp={madeUp !== null}
        unsorted={compositions?.includes(null) ?? false}
      />
      <Sources catalogs={selected?.catalogs ?? []} models={layers.has("models")} />
    </LabActivity>
  );
}

/** A line of the legend: a small drawing of the mark, and what it is. */
function Key({ children, swatch }: { children: React.ReactNode; swatch: React.ReactNode }) {
  return (
    <li className="flex min-w-0 items-center gap-2 text-xs leading-snug text-foreground/85">
      <svg viewBox="0 0 20 12" className="h-3 w-5 shrink-0" aria-hidden="true">
        {swatch}
      </svg>
      <span className="min-w-0">{children}</span>
    </li>
  );
}

const dot = (color: string, r = 3.5) => <circle cx="10" cy="6" r={r} fill={color} />;
const line = (color: string, dashed = false) => (
  <line
    x1="1"
    y1="6"
    x2="19"
    y2="6"
    stroke={color}
    strokeWidth="2"
    strokeDasharray={dashed ? "3 3" : undefined}
  />
);

/** What the marks on the chart are, for what the step draws. */
function Legend({
  layers,
  madeUp,
  unsorted,
}: {
  layers: ReadonlySet<Layer>;
  madeUp: boolean;
  /** Whether some planet lies where the models can't sort it. */
  unsorted: boolean;
}) {
  return (
    <div className="flex flex-col gap-2">
      <GroupLabel>On the chart</GroupLabel>
      <ul className="grid grid-cols-2 gap-x-3 gap-y-1.5">
        <Key swatch={dot(EARTH_COLOR, 4.5)}>Earth</Key>
        <Key swatch={dot(JUPITER_COLOR, 4.5)}>Jupiter</Key>
        {layers.has("planets") &&
          (layers.has("classes") ? (
            <>
              {COMPOSITIONS.map((c) => (
                <Key key={c} swatch={dot(COMPOSITION_COLORS[c])}>
                  {COMPOSITION_LABELS[c]}
                </Key>
              ))}
              {unsorted && <Key swatch={dot(PLAIN_COLOR)}>Beyond the models</Key>}
            </>
          ) : (
            <Key swatch={dot(PLAIN_COLOR)}>An exoplanet</Key>
          ))}
        {madeUp && (
          <Key swatch={<path d="M10 1 L15 6 L10 11 L5 6 Z" fill="white" />}>
            The planet asked about
          </Key>
        )}
        {layers.has("models") &&
          MODEL_IDS.map((id) => (
            <Key key={id} swatch={line(MODEL_COLORS[id])}>
              {MODELS[id].label}
            </Key>
          ))}
        {layers.has("density") && (
          <Key swatch={line("rgba(255, 255, 255, 0.55)", true)}>Equal density</Key>
        )}
      </ul>
    </div>
  );
}

/** Where the chart's planets and curves come from. */
function Sources({
  catalogs,
  models,
}: {
  catalogs: { name: string; release: string | null }[];
  models: boolean;
}) {
  const archive = catalogs.map((c) => (c.release ? `${c.name} (${c.release})` : c.name));
  return (
    <p className={FINE_PRINT}>
      Planets: {archive.length > 0 ? listInProse(archive) : "the NASA Exoplanet Archive"}, each mass
      and radius as published.
      {models &&
        " Curves: Zeng et al. 2019 (PNAS 116, 9723), from their tables; cold hydrogen is Becker et al. 2014's, as Zeng et al. give it."}
    </p>
  );
}

/** How many planets the chart holds, and how many of the archive's it leaves out, and why. */
function Counts({ s }: { s: Situation }) {
  const facts: Fact[] = [
    {
      label: "On the chart",
      value: count(s.planets.length),
      source: "Planets with a measured mass and a measured radius, neither a limit.",
    },
    ...LEFT_OUT.filter((reason) => s.left[reason] > 0).map((reason): Fact => ({
      label: LEFT_OUT_WORDS[reason].label,
      value: count(s.left[reason]),
      source: `Left out: ${LEFT_OUT_WORDS[reason].text}.`,
    })),
  ];
  return (
    <div className="flex flex-col gap-2">
      <GroupLabel>Of the archive's {count(s.total)} planets</GroupLabel>
      <Facts facts={facts} columns={2} />
    </div>
  );
}

/** The planets marked so far, in the order marked. */
function Marked({ marked, onClear }: { marked: PlanetFacts[]; onClear: () => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <GroupLabel>Marked</GroupLabel>
      <p className="text-sm leading-snug text-foreground/85">
        {marked.length > 0 ? listInProse(marked.map((p) => p.name)) : "None yet."}
      </p>
      {marked.length > 0 && (
        <p className={FINE_PRINT}>
          Choose a marked planet again to unmark it, or{" "}
          <button type="button" onClick={onClear} className={LINK_BUTTON}>
            clear every mark
          </button>
          .
        </p>
      )}
    </div>
  );
}

/** The picked planet, Earth or Jupiter: its mass and radius, and what the layers drawn add. */
function PickedPlanet({
  planet,
  marked,
  layers,
  onClear,
}: {
  planet: PlanetFacts;
  marked: boolean;
  layers: ReadonlySet<Layer>;
  onClear: () => void;
}) {
  const yardstick = isYardstick(planet);
  const earth = planet.name === "Earth";
  const facts: Fact[] = [
    yardstick
      ? {
          label: "Mass",
          value: earth ? "1 M⊕" : `≈ ${roundToSignificant(planet.mass.value, 4)} M⊕`,
          source: earth
            ? "Earth's mass is the chart's unit."
            : "Jupiter's nominal mass, in Earth's: the IAU's nominal values (2015 Resolution B3) converted.",
        }
      : {
          label: "Mass",
          value: `${planet.mass.value} M⊕`,
          extra: <CompactUncertainty u={uncertaintyOf(planet.mass)} />,
          source: "The NASA Exoplanet Archive's mass, as published, in Earth masses.",
        },
    yardstick
      ? {
          label: "Radius",
          value: earth ? "1 R⊕" : `≈ ${roundToSignificant(planet.radius.value, 4)} R⊕`,
          source: earth
            ? "Earth's radius is the chart's unit."
            : `Jupiter's mean radius, ${JUPITER_MEAN_RADIUS_KM.toLocaleString("en-US")} km, the radius of a sphere of its volume, in Earth's (Archinal et al. 2018). Its spin flattens it: across its equator it is ${roundToSignificant(JUPITER.equatorial, 4)} Earths wide.`,
        }
      : {
          label: "Radius",
          value: `${planet.radius.value} R⊕`,
          extra: <CompactUncertainty u={uncertaintyOf(planet.radius)} />,
          source: "The NASA Exoplanet Archive's radius, as published, in Earth radii.",
        },
  ];
  if (layers.has("density")) {
    const gcm3 = roundedText(planet.density.gcm3.value, planet.density.gcm3.error);
    const earths = roundedText(planet.density.earths.value, planet.density.earths.error);
    facts.push(
      {
        label: "Density",
        value: `${gcm3.value} g/cm³`,
        extra: gcm3.extra,
        source:
          "Worked out from the mass and radius: the mass over the volume of a sphere that wide, rounded to its uncertainty.",
      },
      {
        label: "Earth's = 1",
        value: earth ? "1" : earths.value,
        extra: earths.extra,
        source: `The density over Earth's (${roundToSignificant(EARTH_DENSITY, 3)} g/cm³: one Earth mass in a sphere of Earth's radius).`,
      },
    );
  }
  if (layers.has("classes")) {
    facts.push({
      label: "By the curves",
      value: planet.composition ? COMPOSITION_LABELS[planet.composition] : "Beyond the models",
      wide: true,
      source: planet.composition
        ? "Where it lies against the iron, rock and water curves, by its published mass and radius, its errors aside."
        : "Its mass and radius lie where the models' tables don't reach, so they can't say what it is made of.",
    });
  }
  const found = [
    planet.method && `Found by ${methodWords(planet.method)}`,
    planet.year && `in ${planet.year}`,
  ]
    .filter(Boolean)
    .join(" ");
  const kind = yardstick
    ? earth
      ? "Our own planet: the chart's unit of mass and size"
      : "The Sun's largest planet"
    : [planet.host && `It orbits ${planet.host}`, found].filter(Boolean).join(". ");
  return (
    <PickSection
      label="Picked planet"
      pickKey={`${planet.index}:${planet.name}`}
      onClear={onClear}
      title={planet.name}
      kind={marked ? `${kind}. Marked.` : kind}
    >
      <Facts facts={facts} columns={2} />
      {planet.id && (
        <Tiles label="What to do with this planet">
          <Tile asChild>
            <Link
              {...objectLink(idPath({ id: planet.id, object_type: "planet" }))}
              target="_blank"
              rel="noreferrer"
            >
              <FileTextIcon />
              Its page, in a new tab
            </Link>
          </Tile>
        </Tiles>
      )}
    </PickSection>
  );
}
