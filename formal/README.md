# Formal models

Small models of Arcosmos's trickier behaviour, checked with [TLA-ts](https://tla-ts.com): not
for some cases, as a test does, but for every order in which a model's events can happen. They
are for what tests rarely catch: answers that come back out of order, two requests at once, a
process killed halfway.

```sh
pnpm check:models                      # every model, in under a minute
pnpm check:models map resolver         # those whose name contains a word
pnpm check:models connection --trace   # with the steps to each control's failure
```

For each model, `check.mjs` checks that:

1. every rule holds in every state the model can reach;
2. the code it describes is still there (`@models`);
3. with a protection turned off, the rule it protects fails (`@control`).

## What a pass means

**It is about the model.** Four models import the real code and run it: `map-star-budget`,
`portrait-resolution`, `monitor-alerts` and `monitor-mail`. The others are written by hand from
the code beside them, usually because a component, a Worker or PostgreSQL can't run in the
checker. A pass there says the design is right, as long as the model still matches the code.

Nothing can check that match for you. `@models` fails when a named function or constant is gone,
but not when its body changes. After changing code that a model names, read the model again.

Models are also bounded: two requests, three stars, a few failures. Most races show up at that
size, but a pass says nothing about what only happens beyond it.

## The models

| Model | What holds |
| --- | --- |
| `connection` | Revoking an app's connection wins over a sign-in or a refresh in flight, and never takes the next connection's tokens |
| `key-limit` | Two API keys created at once never pass the plan's limit |
| `billing-webhooks` | Once Stripe stops sending, an account's subscriptions are Stripe's, whatever order its events come in |
| `account-deletion` | Nobody can be charged for a deleted account, however a checkout, a payment and the deletion interleave |
| `class-answers` | A class's results end with each student's last answer, and keep the first |
| `kept-work` | Two tabs on one assignment never lose each other's answers, nor give one to another student |
| `student-names` | A class that has stopped asking for names holds none, however students start as it stops |
| `first-party-key` | A revoked first-party key is refused once the minute an isolate keeps it is over |
| `gaia-lookup` | A Gaia build that can't be read for a moment never leaves a wrong match behind |
| `response-cache-settling` | The response cache never keeps an old answer under a new version |
| `response-cache-killed-ingest` | Old answers retire even when the ingest is killed after publishing |
| `monitor-alerts` | An outage is two emails: one when it starts, one when it ends. Overdue data is emailed again each week between |
| `monitor-mail` | An alert that can't be sent is sent later: none lost, repeated or out of order, and no reminders pile up |
| `name-completion` | Enter picks a name only if the reader chose it since typing |
| `home-request` | The home page's request box ends on the answer to the last request sent |
| `resolver-choices` | Each line ends with the last candidate chosen for it |
| `exploration` | A sphere counted as loaded has its stars on the map |
| `measuring` | The distance shown is the picked star's own |
| `map-pool` | The star field comes to rest, and never holds more than its pool |
| `map-retry` | A node that fails to load is loaded in the end |
| `map-hidden-stars` | No star is drawn twice |
| `map-star-budget` | The star budget doesn't climb back to a level it just left |
| `portrait-resolution` | Neither does a portrait's resolution, and it stays within the screen's range |

## Writing one

A model is a TypeScript file, `models/<name>.tla.ts`:

```ts
// What holds, in a sentence, and the code it is about.
// @models api/src/v1/api-keys.ts max_active_keys createApiKeyRoute
// @control LOCKS_THE_ACCOUNT=false breaks neverMoreKeysThanThePlanAllows
const LOCKS_THE_ACCOUNT = true;

let active = 1; // a top-level `let` is the model's state

export function insert(): void {
  // an exported function is something that can happen, at any moment
}

export function neverMoreKeysThanThePlanAllows(): boolean {
  // an exported function that returns a boolean is a rule, true in every state
  return active <= 2;
}
```

- **Split at each `await`.** Whatever can happen between two lines of the real code has to be
  able to happen between two actions of the model. One action per statement for SQL, one per
  stretch between `await`s for TypeScript. Actions can't be `async`.
- **An action that can't happen yet returns** without changing anything.
- **Arguments are choices.** `answered(works: boolean)` is tried with both. Use small unions
  (`"a" | "b"`), and not `string` or `number`, where the checker picks a few samples of its own.
- **Keep it small.** A `/** @constraint */` function says which states to go on from, for a
  clock or a counter that would otherwise grow forever.
- **For "in the end" rules,** mark the rule `@eventually` (it becomes true) or
  `@eventuallyAlways` (it becomes true and stays so), and mark `@fair` each action that is sure
  to happen when it can: a timer that fires, a request that answers. Leave out what may never
  happen, such as a click.
- **Give every model a control.** Make the protection a constant and turn it off in a `@control`
  line; the rule named must then fail. Where the model runs the real code there is no
  protection to turn off, so claim something stricter than is true instead (`BLOCK=60000` where
  the code waits 30 s). Without a control, a rule that can never fail looks the same as one that
  holds.
- **Don't weaken a rule to make it pass.** Show the steps, decide whether the code or the rule
  is wrong, and write down in the model what isn't held, as `name-completion` does.

`--trace` prints the steps to each control's failure, which is the quickest way to see whether a
model does what you meant. TLA-ts's own guide is at <https://tla-ts.com/llms.txt>.

## On Windows

`tla` 0.0.22 doesn't run on Windows: it expects paths without a drive letter. `check.mjs`
preloads `windows/posix-paths.mjs` there, which gives it such paths and changes nothing else.
Try without it after upgrading `tla`, and delete `windows/` once it isn't needed.
