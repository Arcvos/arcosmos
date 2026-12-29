// An API answer, to read: its JSON as JSON.stringify(value, null, 2) writes it, whose arrays and
// objects fold and open as in an editor. An answer can be 1,500 lines, most of them a star's other
// names, so it opens folded to what tells a reader most (openAtFirst), and only the lines shown
// are drawn. It draws its own colors, the ones shiki.tsx gives JSON: a line of JSON is simple
// enough, and Shiki would be 80 KB more for a page to load, then slow on a long answer.
//
// For the keyboard and a screen reader it is one tree with one stop: Up and Down move a line,
// Right opens and Left folds or goes to what holds it, Enter and Space do either.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronRightIcon } from "lucide-react";
import { cn } from "cn";
import { CopyButton } from "#/components/apps/CopyButton";
import { Button } from "#/components/ui/button";
import { FOCUS, WELL } from "#/components/ui/looks";
import { CODE_TEXT } from "./highlight";
import {
  foldableIds,
  isFoldable,
  jsonRows,
  openAtFirst,
  pathId,
  previewOf,
  type JsonRow,
} from "./json-rows";

/** Dark+'s colors for JSON, as shiki.tsx gives them (JsonTree.test.ts). */
export const JSON_COLORS = {
  key: "#9CDCFE",
  string: "#CE9178",
  number: "#B5CEA8",
  constant: "#569CD6",
} as const;

export function JsonTree({
  value,
  label,
  title,
  open: openKeys,
  className,
}: {
  value: unknown;
  /** What it is, for a screen reader: "The answer's JSON". */
  label: string;
  /** What's over it, beside its buttons: the answer's status and where it came from. */
  title?: React.ReactNode;
  /** Arrays in `data` and `metadata` to open at first however long, by their keys. */
  open?: readonly string[];
  className?: string;
}) {
  const id = useId();
  const tree = useRef<HTMLDivElement>(null);
  const opensWith = useMemo(() => openAtFirst(value, openKeys), [value, openKeys]);
  const [open, setOpen] = useState<ReadonlySet<string>>(opensWith);
  // The line the keyboard is on.
  const [active, setActive] = useState(pathId([]));
  const [shown, setShown] = useState(value);
  // Another answer starts folded as one does, whatever was open in the last.
  if (shown !== value) {
    setShown(value);
    setOpen(opensWith);
    setActive(pathId([]));
  }

  const rows = useMemo(() => jsonRows(value, (row) => open.has(row)), [value, open]);
  // A closing bracket isn't a line to stop on: it says nothing.
  const stops = useMemo(() => rows.filter((row) => row.kind !== "close"), [rows]);
  const foldable = useMemo(() => foldableIds(value), [value]);
  const text = useMemo(() => JSON.stringify(value, null, 2), [value]);
  const allOpen = open.size >= foldable.length;

  useEffect(() => {
    tree.current?.scrollTo({ top: 0, left: 0 });
  }, [value]);

  function toggle(row: JsonRow) {
    if (row.kind !== "open" && row.kind !== "folded") return;
    setActive(row.id);
    setOpen((was) => {
      const now = new Set(was);
      if (!now.delete(row.id)) now.add(row.id);
      return now;
    });
  }

  function goTo(row: JsonRow | undefined) {
    if (!row) return;
    setActive(row.id);
    document.getElementById(`${id}${row.id}`)?.scrollIntoView({ block: "nearest" });
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const at = stops.findIndex((row) => row.id === active);
    const row = stops[at];
    if (!row) return;
    if (event.key === "ArrowDown") goTo(stops[at + 1]);
    else if (event.key === "ArrowUp") goTo(stops[at - 1]);
    else if (event.key === "Home") goTo(stops[0]);
    else if (event.key === "End") goTo(stops.at(-1));
    else if (event.key === "Enter" || event.key === " ") toggle(row);
    else if (event.key === "ArrowRight") {
      if (row.kind === "folded") toggle(row);
      else if (row.kind === "open") goTo(stops[at + 1]);
    } else if (event.key === "ArrowLeft") {
      if (row.kind === "open") toggle(row);
      else goTo(stops.find((r) => r.id === pathId(row.path.slice(0, -1))));
    } else return;
    event.preventDefault();
  }

  return (
    <div className={cn(WELL, "flex min-w-0 flex-col", className)}>
      <div className="flex min-h-12 items-center gap-1 border-b py-1.5 pr-2 pl-4">
        <div className="min-w-0 flex-1">{title}</div>
        {foldable.length > opensWith.size && (
          <Button
            variant="quiet"
            size="sm"
            onClick={() => setOpen(allOpen ? opensWith : new Set(foldable))}
          >
            {allOpen ? "Fold" : "Unfold all"}
          </Button>
        )}
        <CopyButton text={text} label="Copy the JSON" />
      </div>
      <div
        ref={tree}
        role="tree"
        aria-label={label}
        aria-activedescendant={`${id}${active}`}
        tabIndex={0}
        onKeyDown={onKeyDown}
        className={cn(
          FOCUS,
          CODE_TEXT,
          "group/tree min-h-0 flex-1 overflow-auto rounded-b-xl [scrollbar-width:thin] py-2.5 font-mono text-xs leading-6 focus-visible:ring-inset pointer-coarse:leading-7",
        )}
      >
        {/* As wide as its longest line, so a line's fill reaches across when it scrolls. */}
        <div role="none" className="w-max min-w-full">
          {rows.map((row) => (
            <Row
              key={row.id}
              row={row}
              id={`${id}${row.id}`}
              active={row.id === active}
              onToggle={toggle}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function Row({
  row,
  id,
  active,
  onToggle,
}: {
  row: JsonRow;
  id: string;
  active: boolean;
  onToggle: (row: JsonRow) => void;
}) {
  const folds = row.kind === "open" || row.kind === "folded";
  const [start, end] = Array.isArray(row.value) ? "[]" : "{}";
  const indent = { paddingLeft: `calc(${row.depth * 2}ch + 1.75rem)` };
  if (row.kind === "close") {
    return (
      <div role="none" aria-hidden="true" className="pr-4 whitespace-pre" style={indent}>
        {end}
        {row.comma && ","}
      </div>
    );
  }
  return (
    <div
      id={id}
      role="treeitem"
      aria-level={row.depth + 1}
      aria-expanded={folds ? row.kind === "open" : undefined}
      aria-selected={active}
      onClick={() => {
        // Dragging over a line selects its text.
        if (window.getSelection()?.isCollapsed !== false) onToggle(row);
      }}
      className={cn(
        "relative pr-4 whitespace-pre",
        folds && "cursor-pointer hover:bg-white/5",
        active && "group-focus-visible/tree:bg-white/10",
      )}
      style={indent}
    >
      {folds && (
        <ChevronRightIcon
          aria-hidden="true"
          className={cn(
            "absolute top-1/2 size-3.5 -translate-x-4.5 -translate-y-1/2 text-muted-foreground",
            row.kind === "open" && "rotate-90",
          )}
        />
      )}
      {row.name !== null && <Key name={row.name} />}
      {row.kind === "open" ? (
        start
      ) : row.kind === "folded" && isFoldable(row.value) ? (
        <Folded value={row.value} />
      ) : (
        <Plain value={row.value} />
      )}
      {row.comma && ","}
    </div>
  );
}

function Key({ name }: { name: string }) {
  return (
    <>
      <span style={{ color: JSON_COLORS.key }}>{JSON.stringify(name)}</span>
      {": "}
    </>
  );
}

function Plain({ value }: { value: unknown }) {
  const color =
    typeof value === "string"
      ? JSON_COLORS.string
      : typeof value === "number"
        ? JSON_COLORS.number
        : typeof value === "object" && value !== null
          ? undefined
          : JSON_COLORS.constant;
  return <span style={{ color }}>{JSON.stringify(value)}</span>;
}

/** A folded value: how many items an array has, or an object's first few values. */
function Folded({ value }: { value: object }) {
  if (Array.isArray(value)) {
    return (
      <>
        {"[ "}
        <span className="text-muted-foreground">
          {value.length} {value.length === 1 ? "item" : "items"}
        </span>
        {" ]"}
      </>
    );
  }
  const { shown, more } = previewOf(value);
  return (
    <>
      {"{ "}
      {shown.map(([name, item], i) => (
        <span key={name}>
          {i > 0 && ", "}
          <Key name={name} />
          <Plain value={item} />
        </span>
      ))}
      {more && <span className="text-muted-foreground">{shown.length > 0 ? ", …" : "…"}</span>}
      {" }"}
    </>
  );
}
