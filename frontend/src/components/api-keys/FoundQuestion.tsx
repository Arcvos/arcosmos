import { useEffect, useId, useState } from "react";
import { Link } from "@tanstack/react-router";
import type { FoundIn } from "api/rpc";
import { Button } from "#/components/ui/button";
import { Card, CardTitle } from "#/components/ui/card";
import { ToggleButton } from "#/components/ui/controls";
import { Field, Input } from "#/components/ui/input";
import { LINK } from "#/components/ui/looks";
import { Problem } from "#/components/ui/message";
import { answerHowFound, asksHowFound } from "#/server/survey";

/** The API's list (FOUND_IN in api/src/survey/schemas.ts), in words. */
const LABELS: Record<FoundIn, string> = {
  youtube: "YouTube",
  hacker_news: "Hacker News",
  reddit: "Reddit",
  search_engine: "A search engine",
  ai_assistant: "An AI assistant",
  code_directory: "GitHub, npm or PyPI",
  someone_told_me: "Someone told me",
  other: "Somewhere else",
};
const CHOICES = Object.keys(LABELS) as FoundIn[];

/** DETAIL_MAX in the same file. */
const DETAIL_MAX = 200;

/**
 * "How did you find Arcosmos?", asked once, under the first key an account makes. Mount it once
 * a key has been made: it asks the API whether this was the first, and shows nothing if it
 * wasn't, if the question was answered or skipped before, or if the API can't say.
 */
export function FoundQuestion() {
  const [stage, setStage] = useState<"hidden" | "asking" | "thanked">("hidden");
  const [source, setSource] = useState<FoundIn | null>(null);
  const [detail, setDetail] = useState("");
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const id = useId();

  useEffect(() => {
    let current = true;
    asksHowFound()
      .then((ask) => {
        if (current && ask) setStage("asking");
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, []);

  if (stage === "hidden") return null;
  if (stage === "thanked") {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Thanks, that helps.
      </p>
    );
  }

  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (!source) return;
    setSending(true);
    setFailed(false);
    const answer = source === "other" ? { source, detail } : { source };
    const kept = await answerHowFound({ data: answer }).catch(() => false);
    setSending(false);
    if (kept) setStage("thanked");
    else setFailed(true);
  }

  function skip() {
    // Gone at once, whether or not the API hears of it.
    setStage("hidden");
    void answerHowFound({ data: { source: null } }).catch(() => {});
  }

  return (
    <Card asChild>
      <form onSubmit={send} aria-labelledby={`${id}-title`}>
        <CardTitle
          text={
            <>
              Optional, and asked only once. We use it to see what brings people here, as our{" "}
              <Link to="/privacy" hash="signing-in" target="_blank" className={LINK}>
                privacy policy
              </Link>{" "}
              says.
            </>
          }
        >
          <span id={`${id}-title`}>How did you find Arcosmos?</span>
        </CardTitle>
        <div role="group" aria-labelledby={`${id}-title`} className="flex flex-wrap gap-2">
          {CHOICES.map((choice) => (
            <ToggleButton key={choice} on={source === choice} onClick={() => setSource(choice)}>
              {LABELS[choice]}
            </ToggleButton>
          ))}
        </div>
        {source === "other" && (
          <Field id={`${id}-detail`} label="Where?" hint="Optional">
            <Input
              id={`${id}-detail`}
              value={detail}
              onChange={(event) => setDetail(event.target.value)}
              maxLength={DETAIL_MAX}
              autoComplete="off"
              autoFocus
            />
          </Field>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="lg" disabled={!source || sending}>
            {sending ? "Sending…" : "Send"}
          </Button>
          <Button type="button" variant="quiet" size="lg" onClick={skip} disabled={sending}>
            Skip
          </Button>
        </div>
        {failed && <Problem>That couldn't be sent. Try again, or skip it.</Problem>}
      </form>
    </Card>
  );
}
