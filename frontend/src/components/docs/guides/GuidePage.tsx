import { useId, useSyncExternalStore } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react";
import { CopyButton } from "#/components/apps/CopyButton";
import { CONTENTS_HEADING, CONTENTS_LINK, CONTENTS_LIST, DocsSwitch } from "../Contents";
import { CODE_TEXT, Highlighted, type Lang } from "../highlight";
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

/** The look of a link inside a guide's text. */
export const LINK_CLASS =
  "text-nebula-soft underline-offset-4 hover:text-foreground hover:underline";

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
    <main className="pt-(--header-height) pb-24">
      <div className="gutter mx-auto grid max-w-6xl gap-12 pt-[clamp(2rem,6svh,4rem)] lg:grid-cols-[15rem_minmax(0,1fr)] xl:gap-16">
        <GuidesNav current={to} />
        <article className="flex min-w-0 max-w-3xl flex-col gap-12">
          <header className="flex flex-col gap-5">
            <Link
              to="/docs/guides"
              className="self-start text-xs font-medium tracking-[0.16em] text-nebula-soft uppercase hover:text-foreground"
            >
              Guides
            </Link>
            <h1 className="font-display text-[clamp(1.9rem,4.5vw,3.25rem)] leading-[0.98] font-black text-balance uppercase font-stretch-125%">
              {guide.title}
            </h1>
            <div className="max-w-[65ch] text-lg leading-relaxed text-foreground/85">{lead}</div>
            {!MAKES_ITS_CLIENT.includes(to) && (
              <p className="text-sm text-muted-foreground">
                The TypeScript and Python examples use a client made as{" "}
                <Link to="/docs/guides/getting-started" hash="install" className={LINK_CLASS}>
                  Getting started
                </Link>{" "}
                shows, named <Code>astro</Code>.
              </p>
            )}
          </header>
          {children}
          <nav
            aria-label="More guides"
            className="grid gap-3 border-t border-border/60 pt-8 sm:grid-cols-2"
          >
            {previous ? (
              <Link
                to={previous.to}
                className="group flex flex-col gap-1 rounded-lg border border-border p-4 hover:bg-muted/50"
              >
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <ArrowLeftIcon className="size-3.5" /> Previous
                </span>
                <span className="font-medium">{previous.title}</span>
              </Link>
            ) : (
              <span />
            )}
            {next ? (
              <Link
                to={next.to}
                className="group flex flex-col items-end gap-1 rounded-lg border border-border p-4 text-right hover:bg-muted/50"
              >
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  Next <ArrowRightIcon className="size-3.5" />
                </span>
                <span className="font-medium">{next.title}</span>
              </Link>
            ) : (
              <Link
                to="/docs/api"
                className="group flex flex-col items-end gap-1 rounded-lg border border-border p-4 text-right hover:bg-muted/50"
              >
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  Every route <ArrowRightIcon className="size-3.5" />
                </span>
                <span className="font-medium">API reference</span>
              </Link>
            )}
          </nav>
        </article>
      </div>
    </main>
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

/** A part of a guide, with an anchor of its own. */
export function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      className="flex scroll-mt-[calc(var(--header-height)+1.5rem)] flex-col gap-4 leading-relaxed text-foreground/85"
    >
      <h2
        id={`${id}-heading`}
        className="font-display text-[clamp(1.25rem,2.5vw,1.6rem)] leading-none font-black text-foreground font-stretch-125% uppercase"
      >
        <a href={`#${id}`} className="hover:text-nebula-soft">
          {title}
        </a>
      </h2>
      {children}
    </section>
  );
}

export function Code({ children }: { children: React.ReactNode }) {
  return <code className="font-mono text-[0.85em] text-nebula-soft">{children}</code>;
}

export function List({ children }: { children: React.ReactNode }) {
  return <ul className="flex list-disc flex-col gap-2 pl-5 marker:text-nebula-soft">{children}</ul>;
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
      <div className="overflow-hidden rounded-lg border border-border bg-void">
        <div className="flex items-center justify-between gap-2 border-b border-border/60 pr-1.5 pl-1">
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
                className="border-b-2 border-transparent px-2.5 py-2 text-xs text-muted-foreground hover:text-foreground aria-selected:border-nebula aria-selected:text-foreground"
              >
                {l.label}
              </button>
            ))}
          </div>
          <CopyButton text={texts[language]} label="Copy the example" />
        </div>
        {LANGUAGES.map((l) => (
          <pre
            key={l.id}
            id={`${id}-${l.id}`}
            role="tabpanel"
            aria-labelledby={`${id}-${l.id}-tab`}
            hidden={l.id !== language}
            className={`overflow-x-auto p-4 font-mono text-xs leading-5 ${CODE_TEXT}`}
          >
            <code>
              <Highlighted code={texts[l.id]} lang={l.lang} />
            </code>
          </pre>
        ))}
      </div>
      {caption && (
        <figcaption className="text-sm leading-relaxed text-muted-foreground">{caption}</figcaption>
      )}
    </figure>
  );
}

/** Code that isn't a request, such as an install command, to copy. */
export function Snippet({ code, lang, label }: { code: string; lang: Lang; label: string }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-border bg-void p-3">
      <pre className={`min-w-0 flex-1 overflow-x-auto font-mono text-xs leading-5 ${CODE_TEXT}`}>
        <code>
          <Highlighted code={code} lang={lang} />
        </code>
      </pre>
      <CopyButton text={code} label={label} />
    </div>
  );
}

/** Part of an answer as the API sends it. */
export function Answer({ value, caption }: { value: unknown; caption: React.ReactNode }) {
  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
        {caption}
      </figcaption>
      <pre
        className={`overflow-x-auto rounded-lg border border-border/60 bg-background/50 p-4 font-mono text-xs leading-5 ${CODE_TEXT}`}
      >
        <code>
          <Highlighted code={JSON.stringify(value, null, 2)} lang="json" />
        </code>
      </pre>
    </figure>
  );
}

/** A remark set off from the text: a caveat, or what to do instead. */
export function Note({ children }: { children: React.ReactNode }) {
  return (
    <aside className="rounded-r-lg border-l-2 border-nebula bg-secondary/40 px-4 py-3 text-sm leading-relaxed text-foreground/90">
      {children}
    </aside>
  );
}
