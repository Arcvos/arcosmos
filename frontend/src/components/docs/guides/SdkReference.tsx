// The SDK guides' reference parts: every method, group by group, and the errors, each as its
// language writes it. The data is sdk-methods.ts, which its test holds to both SDKs.
import { Link } from "@tanstack/react-router";
import { inline } from "../Markdown";
import { CODE_TEXT, Highlighted } from "../highlight";
import { SDK_ERRORS, SDK_GROUPS, type SdkGroup } from "./sdk-methods";

type SdkLang = "ts" | "python";

/** A group's anchor on the page: `methods-objects`. */
function groupId(group: SdkGroup) {
  return `methods-${group.ts.toLowerCase()}`;
}

const VERB_TONES: Record<string, string> = {
  GET: "text-nebula-soft",
  POST: "text-cool",
  DELETE: "text-destructive",
};

/** Every method of the SDK, by group, each with its route in the API reference. */
export function MethodReference({ lang }: { lang: SdkLang }) {
  return (
    <div className="flex flex-col gap-10">
      <nav aria-label="Method groups" className="flex flex-wrap gap-2">
        {SDK_GROUPS.map((group) => (
          <a
            key={group.ts}
            href={`#${groupId(group)}`}
            className="rounded-md border border-border px-2.5 py-1 font-mono text-xs text-foreground/85 hover:bg-muted/60 hover:text-foreground"
          >
            {group[lang]}
          </a>
        ))}
      </nav>
      {SDK_GROUPS.map((group) => (
        <section
          key={group.ts}
          id={groupId(group)}
          aria-labelledby={`${groupId(group)}-heading`}
          className="flex scroll-mt-[calc(var(--header-height)+1.5rem)] flex-col gap-3"
        >
          <div className="flex flex-col gap-1">
            <h3 id={`${groupId(group)}-heading`} className="font-mono text-base font-semibold">
              <a href={`#${groupId(group)}`} className="hover:text-nebula-soft">
                astro.{group[lang]}
              </a>
            </h3>
            <p className="text-sm text-muted-foreground">{group.summary}</p>
          </div>
          <ul className="flex flex-col divide-y divide-border/60 overflow-hidden rounded-lg border border-border bg-void">
            {group.methods.map((method) => {
              const [verb, path] = method.route.split(" ");
              return (
                <li key={method.operation} className="flex flex-col gap-2 px-4 py-3.5">
                  <code className={`font-mono text-[13px] leading-6 break-words ${CODE_TEXT}`}>
                    <Highlighted code={`astro.${method[lang]}`} lang={lang} />
                  </code>
                  <p className="text-sm leading-relaxed text-foreground/80">{method.summary}</p>
                  {method.optional && (
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Optional:{" "}
                      {method.optional.map((name, i) => (
                        <span key={name}>
                          {i > 0 && ", "}
                          <code className="font-mono text-foreground/80">{name}</code>
                        </span>
                      ))}
                    </p>
                  )}
                  {method.returns && (
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Returns {method.returns[lang]}.
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    <Link
                      to="/docs/api"
                      hash={method.operation}
                      className="font-mono text-muted-foreground hover:text-foreground"
                    >
                      <span className={`font-semibold ${VERB_TONES[verb!] ?? ""}`}>{verb}</span>{" "}
                      {path}
                    </Link>
                    {method.paged && (
                      <span className="rounded border border-border px-1.5 py-px text-[11px] text-muted-foreground">
                        Paged
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** The errors a request can meet: their codes and statuses, and in Python, their classes. */
export function ErrorTable({ lang }: { lang: SdkLang }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">
              {lang === "python" ? "Class" : "Code"}
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Status
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              When
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60">
          {SDK_ERRORS.map((error) => (
            <tr key={error.code} className="align-top">
              <td className="px-3 py-2.5 font-mono text-xs whitespace-nowrap text-nebula-soft">
                {lang === "python" ? error.python : error.code}
              </td>
              <td className="px-3 py-2.5 font-mono text-xs text-muted-foreground">
                {error.status}
              </td>
              <td className="markdown px-3 py-2.5 text-foreground/80">{inline(error.meaning)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
