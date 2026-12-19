// What an app's page holds under its frame: how to read what the app draws, and the way to the
// lab built on it. Why there's nothing to draw is a <Message> (components/ui/message.tsx).
import { Link } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";
import { Card, CardTitle } from "#/components/ui/card";
import { Button } from "#/components/ui/button";

/** One thing to know of the drawing: its axes, what it leaves out. */
export function Reading({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardTitle as="h3" text={children}>
        {title}
      </CardTitle>
    </Card>
  );
}

/** The lab built on the app, for a teacher who found the app first. */
export function LabPointer({
  lab,
  title,
  children,
}: {
  /** The lab's id. */
  lab: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="flex-row flex-wrap items-center justify-between">
      <CardTitle as="h3" text={children} className="max-w-2xl">
        {title}
      </CardTitle>
      <Button asChild>
        <Link to="/labs/$lab" params={{ lab }}>
          The lab
          <ArrowRightIcon />
        </Link>
      </Button>
    </Card>
  );
}
