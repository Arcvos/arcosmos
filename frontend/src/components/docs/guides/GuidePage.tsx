import { useId, useSyncExternalStore } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react";
import { cn } from "cn";
import { CopyButton } from "#/components/apps/CopyButton";
import { ContentPage, PageHeading } from "#/components/layout/ContentPage";
import { GroupLabel } from "#/components/ui/facts";
import { LINK, LINK_PANEL, WELL } from "#/components/ui/looks";
import { Code } from "#/components/ui/prose";
import { TAB } from "#/components/ui/tabs";
import { CodeText } from "../CodeBox";
import { CONTENTS_HEADING, CONTENTS_LINK, CONTENTS_LIST, DocsSwitch } from "../Contents";
import type { Lang } from "../highlight";
import { EXAMPLES, curlOf, type ExampleName } from "./examples";
import { GUIDES, guideAt, type GuidePath } from "./guides";

// A guide's page and the pieces its text is built from. Every example is written out in the
// server's HTML in all three languages, the ones not chosen hidden, so search engines and
// readers without JavaScript have them all.

/** The guides that make their own client, so don't point to Getting started's. */
const MAKES_ITS_CLIENT: GuidePath[] = [
  "/docs/guides/getting-started",
  "/docs/guides/typescript",
  "/docs/guides/python",
  "/docs/guides/mcp",
];

export function GuidePage({
  to,
  lead,
  children,
}: {
  to: GuidePath;
  /** The paragraph under the title: what the guide shows how to do. */
  lead: React.ReactNode;
  children: React.ReactNode;
}) {
  const guide = guideAt(to);
  const at = GUIDES.findIndex((g) => g.to === to);
  const previous = GUIDES[at - 1];
  const next = GUIDES[at + 1];
  return (
    <ContentPage width="text" aside={<GuidesNav current={to} />}>
      <PageHeading
        eyebrow={
          <Link to="/docs/guides" className={LINK}>
            Guides
          </Link>
        }
        title={guide.title}
      >
        <div>{lead}</div>
        {!MAKES_ITS_CLIENT.includes(to) && (
          <p className="text-sm text-muted-foreground">
            The TypeScript and Python examples use a client made as{" "}
            <Link to="/docs/guides/getting-started" hash="install" className={LINK}>
              Getting started
            </Link>{" "}
            shows, named <Code>astro</Code>.
          </p>
        )}
      </PageHeading>
      {children}
      <nav aria-label="More guides" className="grid gap-3 border-t pt-8 sm:grid-cols-2">
        {previous ? (
          <Link to={previous.to} className={cn(LINK_PANEL, "flex-col gap-1 p-5")}>
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <ArrowLeftIcon className="size-3.5" /> Previous
            </span>
            <span className="text-md font-semibold">{previous.title}</span>
          </Link>
        ) : (
          <span />
        )}
        <Link
          to={next ? next.to : "/docs/api"}
          className={cn(LINK_PANEL, "flex-col items-end gap-1 p-5 text-right")}
        >
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {next ? "Next" : "Every route"} <ArrowRightIcon className="size-3.5" />
          </span>
          <span className="text-md font-semibold">{next ? next.title : "API reference"}</span>
        </Link>
      </nav>
    </ContentPage>
  );
}

/** Every guide, beside the page on a wide screen, the current one marked. */
export function GuidesNav({ current }: { current?: GuidePath }) {
  return (
    <nav aria-label="Guides" className="hidden lg:block">
      <div className="sticky top-[calc(var(--header-height)+1.5rem)] flex flex-col gap-9 text-sm">
        <DocsSwitch current="guides" />
        <div className="flex flex-col gap-3">
          <Link to="/docs/guides" className={CONTENTS_HEADING}>
            Guides
          </Link>
          <ul className={CONTENTS_LIST}>
            {GUIDES.map((guide) => (
              <li key={guide.to}>
                <Link
                  to={guide.to}
                  aria-current={guide.to === current ? "page" : undefined}
                  data-current={guide.to === current ? "" : undefined}
                  className={CONTENTS_LINK}
                >
                  {guide.title}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </nav>
  );
}

// --- Examples -------------------------------------------------------------------------------

const LANGUAGES = [
  { id: "curl", label: "curl", lang: "bash" },
  { id: "ts", label: "TypeScript", lang: "ts" },
  { id: "python", label: "Python", lang: "python" },
] as const satisfies { id: string; label: string; lang: Lang }[];
type Language = (typeof LANGUAGES)[number]["id"];

// The language chosen holds for every example, on every guide, and is kept in localStorage.
// The server renders curl; the reader's choice shows once the page hydrates.
const STORAGE_KEY = "arcosmos.docs.language";
const listeners = new Set<() => void>();
let chosen: Language | null = null;

function isLanguage(value: unknown): value is Language {
  return LANGUAGES.some((l) => l.id === value);
}

function storedLanguage(): Language {
  if (chosen) return chosen;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return isLanguage(stored) ? stored : "curl";
  } catch {
    return "curl";
  }
}

function chooseLanguage(language: Language) {
  chosen = language;
  try {
    localStorage.setItem(STORAGE_KEY, language);
  } catch {
    // Storage refused: the choice holds for this page only.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return;
    chosen = null;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function useLanguage() {
  return useSyncExternalStore(subscribe, storedLanguage, () => "curl" as const);
}

/** An example from examples.ts, as curl, TypeScript or Python, the reader's choice shown. */
export function Example({ name, caption }: { name: ExampleName; caption?: React.ReactNode }) {
  const example = EXAMPLES[name];
  const texts: Record<Language, string> = {
    curl: curlOf(example.request),
    ts: example.ts,
    python: example.python,
  };
  const language = useLanguage();
  const id = useId();
  return (
    <figure className="flex flex-col gap-2">
      <div className={cn(WELL, "overflow-hidden")}>
        <div className="flex items-center justify-between gap-2 border-b pr-2 pl-1">
          <div role="tablist" aria-label="Language" className="flex">
            {LANGUAGES.map((l) => (
              <button
                key={l.id}
                type="button"
                role="tab"
                id={`${id}-${l.id}-tab`}
                aria-selected={l.id === language}
                aria-controls={`${id}-${l.id}`}
                onClick={() => chooseLanguage(l.id)}
                className={cn(TAB, "-mb-px h-10 px-3 text-xs")}
              >
                {l.label}
              </button>
            ))}
          </div>
          <CopyButton text={texts[language]} label="Copy the example" />
        </div>
        {LANGUAGES.map((l) => (
          <CodeText
            key={l.id}
            id={`${id}-${l.id}`}
            role="tabpanel"
            aria-labelledby={`${id}-${l.id}-tab`}
            hidden={l.id !== language}
            code={texts[l.id]}
            lang={l.lang}
            className="p-4"
          />
        ))}
      </div>
      {caption && (
        <figcaption className="text-sm leading-relaxed text-muted-foreground">{caption}</figcaption>
      )}
    </figure>
  );
}

/** Part of an answer as the API sends it. */
export function Answer({ value, caption }: { value: unknown; caption: React.ReactNode }) {
  return (
    <figure className="flex flex-col gap-2">
      <figcaption>
        <GroupLabel>{caption}</GroupLabel>
      </figcaption>
      <CodeText
        code={JSON.stringify(value, null, 2)}
        lang="json"
        className={cn(WELL, "px-4 py-3")}
      />
    </figure>
  );
}
