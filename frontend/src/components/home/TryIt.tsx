// The home page's request box: a visitor with no account names an object, and sees the request
// and the API's own answer to it. The site sends it with its own key (server/try-request.ts), as
// its apps do. Before the first request it shows an example answer that is part of the page
// (example-answer.ts), so the page renders, and stays in the page cache, whatever the API does.
import { useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRightIcon, LoaderCircleIcon, SearchXIcon, SplitIcon } from "lucide-react";
import { cn } from "cn";
import { pathSegment } from "#/components/apps/ApiCallsSheet";
import { objectTypeLabel } from "#/components/apps/format";
import { NameCompletionBox } from "#/components/apps/NameCompletion";
import { CodeBox, CodeText } from "#/components/docs/CodeBox";
import { curlOf } from "#/components/docs/curl";
import { Status } from "#/components/docs/http";
import { JsonTree } from "#/components/docs/JsonTree";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { GroupLabel } from "#/components/ui/facts";
import { InputGroup, InputGroupAddon, InputGroupInput } from "#/components/ui/input-group";
import { CHIP, WELL } from "#/components/ui/looks";
import { Message } from "#/components/ui/message";
import { sendRequest } from "#/server/try-request";
import { EXAMPLE_ANSWER, EXAMPLE_NAME } from "./example-answer";
import { MAX_NAME, readAnswer, reasonOf, sizeOf, type Answer, type Outcome } from "./outcome";

/** The API, as the commands on the page name it. */
const API_ORIGIN = "https://api.arcosmos.space";

/** Others to try, each a kind of its own: a giant star, a system, a planet's host, a galaxy. */
const EXAMPLES = ["Betelgeuse", "TRAPPIST-1", "HD 209458", "Andromeda Galaxy"];

/** What of a long answer is open at first: the values, one to a line. */
const OPEN = ["measurements", "derived"];

/** What the answer's box holds. */
type Shown =
  | { state: "example" }
  | { state: "answered"; name: string; answer: Answer }
  /** Nothing came back: the API, the site or the visitor's connection is down. */
  | { state: "unreachable"; name: string };

function objectPath(name: string) {
  return `/objects/${pathSegment(name)}`;
}

export function TryIt() {
  const [value, setValue] = useState(EXAMPLE_NAME);
  const [shown, setShown] = useState<Shown>({ state: "example" });
  const [pending, setPending] = useState<string | null>(null);
  // Counts the requests, so that only the last one sent is shown, whichever answers last.
  const latest = useRef(0);
  const answerBox = useRef<HTMLDivElement>(null);

  async function send(text: string) {
    const name = text.trim();
    if (!name) return;
    setValue(name);
    setPending(name);
    const request = ++latest.current;
    const raw = await sendRequest({ data: name }).catch(() => null);
    if (request !== latest.current) return;
    setShown(
      raw ? { state: "answered", name, answer: readAnswer(raw) } : { state: "unreachable", name },
    );
    setPending(null);
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const typed = new FormData(event.currentTarget).get("q");
    // A phone's keyboard would cover the answer.
    if (window.matchMedia("(pointer: coarse)").matches) {
      (document.activeElement as HTMLElement | null)?.blur();
    }
    void send(typeof typed === "string" ? typed : "");
  }

  /** Sends a name the answer offered. Its button goes with that answer, so the focus moves. */
  function sendOffered(name: string) {
    answerBox.current?.focus({ preventScroll: true });
    void send(name);
  }

  // On two lines, so that a phone breaks it in fewer places.
  const request = curlOf(API_ORIGIN, objectPath(value.trim() || EXAMPLE_NAME)).replace(
    " 'https:",
    " \\\n  'https:",
  );

  return (
    <section id="try" aria-labelledby="try-heading" className="bg-void">
      <div className="gutter mx-auto flex max-w-5xl flex-col gap-8 pt-[clamp(3rem,8svh,6rem)]">
        <div className="flex max-w-3xl flex-col gap-4">
          <h2 id="try-heading" className="heading text-3xl">
            Send a real request
          </h2>
          <p className="text-lg leading-relaxed text-foreground/85">
            No account needed. Name a star, a planet or a galaxy, and read the JSON your own code
            would get.
          </p>
        </div>

        <Card size="lg">
          <div className="flex flex-col gap-3">
            {/* Before the page's scripts load, the form opens the object's page instead. */}
            <form
              action="/apps/lookup"
              method="get"
              onSubmit={submit}
              className="flex flex-col gap-2"
            >
              <label htmlFor="try-name" className="text-sm font-semibold">
                Name or designation
              </label>
              <div className="flex gap-2">
                <NameCompletionBox
                  app="home"
                  value={value}
                  onValueChange={setValue}
                  onPick={(completion) => void send(completion.query)}
                >
                  {(completion) => (
                    <InputGroup>
                      <InputGroupAddon
                        aria-hidden="true"
                        className="pr-0 font-mono text-xs max-sm:hidden"
                      >
                        GET /api/v1/objects/
                      </InputGroupAddon>
                      <InputGroupInput
                        {...completion}
                        id="try-name"
                        name="q"
                        required
                        maxLength={MAX_NAME}
                        autoComplete="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        enterKeyHint="send"
                        // The name it opens with is there to be replaced.
                        onFocus={(event) => {
                          completion.onFocus();
                          event.currentTarget.select();
                        }}
                        className="sm:pl-1"
                      />
                    </InputGroup>
                  )}
                </NameCompletionBox>
                <Button type="submit" variant="main" size="lg" aria-busy={pending !== null}>
                  {pending === null ? (
                    <ArrowRightIcon />
                  ) : (
                    <LoaderCircleIcon className="animate-spin" />
                  )}
                  Send
                </Button>
              </div>
            </form>
            <div className="flex flex-wrap items-center gap-2">
              <span id="try-examples" className="mr-1 text-xs text-muted-foreground">
                Or try
              </span>
              <ul aria-labelledby="try-examples" className="contents">
                {EXAMPLES.map((name) => (
                  <li key={name}>
                    <button type="button" className={CHIP} onClick={() => void send(name)}>
                      {name}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <GroupLabel>The request, with a key of your own</GroupLabel>
            <CodeBox code={request} label="Copy as curl" wrap />
          </div>

          <div
            ref={answerBox}
            role="group"
            aria-label="The answer"
            tabIndex={-1}
            className="flex min-w-0 flex-col gap-3 outline-none"
          >
            <p role="status" className="sr-only">
              {pending !== null
                ? `Asking for ${pending}`
                : shown.state === "answered" && shown.answer.outcome.kind === "found"
                  ? `200 OK: ${sizeOf(shown.answer.text)} of JSON for ${shown.answer.outcome.name}`
                  : ""}
            </p>
            <div
              className={cn(
                "flex min-w-0 flex-col gap-3 transition-opacity",
                pending !== null && "opacity-50",
              )}
            >
              <AnswerView shown={shown} onSend={sendOffered} />
            </div>
          </div>
        </Card>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-[46ch] text-md leading-relaxed text-foreground/85">
            To send it from your own code you need a key. It's free, with no card to enter.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button asChild size="lg">
              <Link to="/api-keys">Get a free key</Link>
            </Button>
            <Button asChild variant="quiet" size="lg">
              <Link to="/docs/guides/getting-started">
                Getting started
                <ArrowRightIcon />
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}

function AnswerView({ shown, onSend }: { shown: Shown; onSend: (name: string) => void }) {
  if (shown.state === "example") {
    return (
      <JsonTree
        value={EXAMPLE_ANSWER}
        open={OPEN}
        label={`Example: part of the answer for ${EXAMPLE_NAME}`}
        title={
          <span className="flex items-center gap-2.5 text-xs text-muted-foreground">
            <Badge>Example</Badge>
            <span>
              Shortened
              <span className="max-sm:hidden">. Send the request for the whole answer</span>
            </span>
          </span>
        }
        className="h-[min(30rem,70svh)]"
      />
    );
  }
  if (shown.state === "unreachable") {
    return (
      <Message inset tone="error" title="The API couldn't be reached">
        <p>
          No answer came back, so there's no status to show. It may be restarting, or your
          connection may be down.
        </p>
        <Button size="sm" onClick={() => onSend(shown.name)}>
          Send it again
        </Button>
      </Message>
    );
  }
  const { answer, name } = shown;
  const found = answer.outcome.kind === "found";
  const title = (
    <span className="flex min-w-0 items-center gap-2.5 text-xs text-muted-foreground">
      <Status status={String(answer.status)} />
      <span className="truncate">
        {reasonOf(answer.status)}
        {reasonOf(answer.status) && ", "}
        {sizeOf(answer.text)}, for {name}
      </span>
    </span>
  );
  return (
    <>
      <Explained name={name} outcome={answer.outcome} onSend={onSend} />
      {answer.json === null ? (
        <div className={cn(WELL, "flex flex-col")}>
          <div className="border-b px-4 py-3">{title}</div>
          <CodeText code={answer.text} wrap className="max-h-60 overflow-auto px-4 py-3" />
        </div>
      ) : (
        <JsonTree
          value={answer.json}
          open={OPEN}
          label={`The JSON answer for ${name}`}
          title={title}
          className={found ? "h-[min(30rem,70svh)]" : "max-h-[min(30rem,70svh)]"}
        />
      )}
    </>
  );
}

/** What an answer that isn't the object means, and what to send instead. */
function Explained({
  name,
  outcome,
  onSend,
}: {
  name: string;
  outcome: Outcome;
  onSend: (name: string) => void;
}) {
  switch (outcome.kind) {
    case "found":
      return null;
    case "ambiguous":
      return (
        <Message
          inset
          icon={SplitIcon}
          title={`“${name}” names ${outcome.candidates.length} objects`}
        >
          <p>The API lists them rather than guess. Ask for one by its id:</p>
          <Offers>
            {outcome.candidates.map((c) => (
              <Offer
                key={c.id}
                name={c.canonical_name}
                type={c.object_type}
                onClick={() => onSend(c.id)}
              />
            ))}
          </Offers>
        </Message>
      );
    case "unknown":
      return (
        <Message inset icon={SearchXIcon} title={`No object is known by “${name}”`}>
          {outcome.suggestions.length > 0 ? (
            <>
              <p>The answer suggests names that look like it. Did you mean:</p>
              <Offers>
                {outcome.suggestions.map((s) => (
                  <Offer
                    key={s.id}
                    name={s.name}
                    type={s.object_type}
                    onClick={() => onSend(s.id)}
                  />
                ))}
              </Offers>
            </>
          ) : (
            <p>
              Try a star's name, or a designation with its catalog, such as HD 10700 or HIP 8102.
            </p>
          )}
        </Message>
      );
    case "limited":
      return (
        <Message inset tone="error" title="Too many requests">
          <p>
            Your address has sent more than this page allows.{" "}
            {outcome.seconds === null
              ? "Try again in a minute."
              : `Try again in ${outcome.seconds} seconds.`}{" "}
            A key of your own has its own limit.
          </p>
        </Message>
      );
    case "invalid":
      return (
        <Message inset tone="error" title="The API can't read that name">
          <p>{outcome.message}</p>
        </Message>
      );
    case "failed":
      return (
        <Message inset tone="error" title="The API couldn't answer">
          <p>{outcome.message}</p>
          <Button size="sm" onClick={() => onSend(name)}>
            Send it again
          </Button>
        </Message>
      );
  }
}

function Offers({ children }: { children: React.ReactNode }) {
  return <ul className="flex flex-wrap gap-2">{children}</ul>;
}

/** An object the answer named, sent by its id: its name may be the one that failed. */
function Offer({
  name,
  type,
  onClick,
}: {
  name: string;
  type: string | null;
  onClick: () => void;
}) {
  return (
    <li>
      <button type="button" className={CHIP} onClick={onClick}>
        {name}
        <span className="text-muted-foreground">{objectTypeLabel(type)}</span>
      </button>
    </li>
  );
}
