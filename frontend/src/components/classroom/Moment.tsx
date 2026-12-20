// When something happened, by the reader's own clock. The server doesn't know where they are, so
// its page holds the moment's place, unseen, until the browser can write it.
import { useHydrated } from "@tanstack/react-router";
import { cn } from "cn";
import { momentText } from "./format";

/** The reader's time zone, or null on the server and until the page has hydrated. */
export function useTimeZone() {
  return useHydrated() ? Intl.DateTimeFormat().resolvedOptions().timeZone : null;
}

export function Moment({ at, form }: { at: string; form?: "long" | "short" }) {
  const zone = useTimeZone();
  return (
    <time dateTime={at} className={cn(!zone && "invisible")}>
      {momentText(at, zone ?? "UTC", form)}
    </time>
  );
}
