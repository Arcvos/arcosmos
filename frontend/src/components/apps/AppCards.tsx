import { Link } from "@tanstack/react-router";
import { Badge } from "#/components/ui/badge";
import { LinkCard } from "#/components/ui/card";
import { LINK_PANEL } from "#/components/ui/looks";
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
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {apps.map((app) => {
        const link = appLink(app);
        return (
          <li key={app.title} className="flex">
            <Link to={link.to} params={link.params} className={LINK_PANEL}>
              <LinkCard
                as={level}
                icon={app.icon}
                title={app.title}
                badge={app.badge && <Badge variant="main">{app.badge}</Badge>}
              >
                {app.summary}
              </LinkCard>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
