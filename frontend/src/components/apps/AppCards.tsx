import { Link } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";
import { Badge } from "#/components/ui/badge";
import { APPS, appLink, type AppEntry } from "./app-list";

/**
 * The apps as cards, each a link with its name and what it does in the words people search
 * with: the apps page, the home page and the 404 page list them so. `level` is the heading
 * level of each app's name, one below the section the cards sit in.
 */
export function AppCards({
  apps = APPS,
  level = "h3",
}: {
  apps?: AppEntry[];
  level?: "h2" | "h3";
}) {
  const Heading = level;
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {apps.map((app) => {
        const Icon = app.icon;
        const link = appLink(app);
        return (
          <li key={app.title} className="flex">
            <Link
              to={link.to}
              params={link.params}
              className="group flex w-full gap-4 rounded-xl border border-border bg-background/40 p-5 transition-colors hover:border-nebula/50 hover:bg-secondary/40"
            >
              <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-secondary/60 text-nebula-soft">
                <Icon className="size-4.5" />
              </span>
              <div className="flex flex-1 flex-col gap-1.5">
                <div className="flex items-center gap-2">
                  <Heading className="font-medium text-foreground">{app.title}</Heading>
                  {app.badge && (
                    <Badge variant="secondary" className="h-4 px-1.5 text-[10px] text-nebula-soft">
                      {app.badge}
                    </Badge>
                  )}
                  <ArrowRightIcon className="ml-auto size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                </div>
                <p className="text-sm leading-relaxed text-muted-foreground">{app.summary}</p>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
