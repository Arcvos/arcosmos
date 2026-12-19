// The SDK guides' reference parts: every method, group by group, and the errors, each as its
// language writes it. The data is sdk-methods.ts, which its test holds to both SDKs.
import { Link } from "@tanstack/react-router";
import { cn } from "cn";
import { Badge } from "#/components/ui/badge";
import { Card } from "#/components/ui/card";
import { CHIP, WELL } from "#/components/ui/looks";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#/components/ui/table";
import { CodeText } from "../CodeBox";
import { inline } from "../Markdown";
import { Method } from "../http";
import { SDK_ERRORS, SDK_GROUPS, type SdkGroup } from "./sdk-methods";

type SdkLang = "ts" | "python";

/** A group's anchor on the page: `methods-objects`. */
function groupId(group: SdkGroup) {
  return `methods-${group.ts.toLowerCase()}`;
}

/** Every method of the SDK, by group, each with its route in the API reference. */
export function MethodReference({ lang }: { lang: SdkLang }) {
  return (
    <div className="flex flex-col gap-10">
      <nav aria-label="Method groups" className="flex flex-wrap gap-2">
        {SDK_GROUPS.map((group) => (
          <a
            key={group.ts}
            href={`#${groupId(group)}`}
            className={cn(CHIP, "font-mono font-semibold")}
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
          <ul className={cn(WELL, "flex flex-col divide-y overflow-hidden")}>
            {group.methods.map((method) => {
              const [verb, path] = method.route.split(" ");
              return (
                <li key={method.operation} className="flex flex-col gap-2 px-4 py-3.5">
                  <CodeText code={`astro.${method[lang]}`} lang={lang} wrap />
                  <p className="text-sm leading-relaxed text-foreground/85">{method.summary}</p>
                  {method.optional && (
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Optional:{" "}
                      {method.optional.map((name, i) => (
                        <span key={name}>
                          {i > 0 && ", "}
                          <code className="font-mono text-foreground/85">{name}</code>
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
                      className="flex items-center gap-2 font-mono text-muted-foreground transition-colors hover:text-foreground"
                    >
                      <Method method={verb!} className="w-12" />
                      {path}
                    </Link>
                    {method.paged && <Badge variant="outline">Paged</Badge>}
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
    <Card flush>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{lang === "python" ? "Class" : "Code"}</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>When</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {SDK_ERRORS.map((error) => (
            <TableRow key={error.code}>
              <TableCell className="align-top font-mono text-xs leading-5">
                {lang === "python" ? error.python : error.code}
              </TableCell>
              <TableCell className="align-top font-mono text-xs leading-5 text-muted-foreground">
                {error.status}
              </TableCell>
              <TableCell className="markdown whitespace-normal text-foreground/85">
                {inline(error.meaning)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}
