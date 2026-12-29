// The orbits and the plot in words (components/labs/shell/LabWords.tsx): each planet's distance
// and year, the two numbers the plot places it by.
import { WordsTable } from "#/components/labs/InWords";
import { withSun, years, type KeplerState, type PlotView, type Situation } from "./lab";

const read = (value: number) =>
  Number(value.toPrecision(3)).toLocaleString("en-US", { maximumSignificantDigits: 3 });

export function KeplerInWords({
  s,
  orbits,
  plot,
}: {
  s: Situation;
  orbits: KeplerState["orbits"];
  plot: PlotView;
}) {
  const both = withSun(plot);
  const tables = [
    ...(orbits === "host" || both ? [{ star: s.host.name, planets: s.planets }] : []),
    ...(orbits === "sun" || both ? [{ star: "The Sun", planets: s.sun }] : []),
  ];
  const waiting = s.planets.filter((o) => !s.marked.includes(o.label)).map((o) => o.label);
  return (
    <>
      <p>
        The planets go around their star, the nearest the fastest.
        {plot !== "none" && " The plot has each planet's distance across and its year up."}
        {(plot === "log" || both) &&
          " Each step on its axes is ten times the last, so a rule like P² = a³ is a straight line."}
        {plot === "lines" &&
          " Through each star's planets runs a line, where Kepler's law puts any planet of that star."}
      </p>
      {waiting.length > 0 && <p>Not on the plot yet: {waiting.join(", ")}.</p>}
      {tables.map(({ star, planets }) => (
        <WordsTable
          key={star}
          caption={`${star}'s planets, nearest first`}
          heads={["Planet", "Distance, AU", "Year, days", "Year, years"]}
          rows={planets.map((o) => [
            o.label,
            read(o.au.value),
            read(o.days.value),
            read(years(s, o).value),
          ])}
        />
      ))}
    </>
  );
}
