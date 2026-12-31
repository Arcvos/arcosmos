# The design system

Every page of the site is made of the same pieces: one set of layouts, one set of components, and
one list of colors, sizes and corners. They grew out of the apps' interface, the Milky Way map's
first of all: neutral dark glass over a black sky, buttons that read as buttons, and one purple.

**To see it,** open `/dev/design` under `pnpm dev`. It is drawn from the real components, so it
can't fall behind them.

| What                                                     | Where                                                         |
| -------------------------------------------------------- | ------------------------------------------------------------- |
| Colors, text sizes, corners, fonts                       | `src/styles.css`                                              |
| Looks, as class names (surfaces, buttons, links, fields) | `src/components/ui/looks.ts`                                  |
| Components                                               | `src/components/ui/`                                          |
| Layouts                                                  | `src/components/layout/ContentPage.tsx`, and the others below |
| What holds it                                            | `pnpm check:design` (`scripts/check-design.mjs`), in CI       |

## The rule

A page never has a size, a color, a corner or a button of its own. It takes them by name. When
what it needs isn't there, add it to the system, as an option any page could use, and show it on
`/dev/design`. A look is changed where it is made, so every page changes with it.

`pnpm check:design` fails on what breaks this. Each exception it allows names its file and says
why (`EXCEPTIONS` in the script). Adding one is the owner's decision.

## A new page

Start from its layout:

| The page                                       | Its layout                                                      |
| ---------------------------------------------- | --------------------------------------------------------------- |
| Draws something: a map, a chart, orbits        | `Viewport` with a `ViewportPanel` (`components/apps/viewport/`) |
| An app with nothing to draw: a list, a form    | `AppShell` (`components/apps/AppLayout.tsx`)                    |
| Anything else: text, cards, tables, a form     | `ContentPage` (`components/layout/ContentPage.tsx`)             |
| A step of a lab                                | `LabFrame` (`components/labs/shell/`)                           |
| The professors' dashboard                      | `ClassroomPage` (`components/classroom/`)                       |
| One thing to do with a lab, beside its drawing | `Cover` (`components/classroom/`)                               |

A `ContentPage` is `narrow` for one form or one decision, `text` for reading, and `wide` (its
default) for cards, tables and charts. It holds a `PageHeading`, then `PageSection`s:

```tsx
<ContentPage>
  <PageHeading eyebrow="Data sources" title="Gaia DR4" action={<Button variant="main">…</Button>}>
    <p>What the page is, in a sentence or two.</p>
  </PageHeading>
  <PageSection id="columns" title="Columns">
    …
  </PageSection>
</ContentPage>
```

`PageHeading` is every page's heading, the dashboard's too. Where it names a section (`eyebrow`), the
page's buttons sit level with that name, so a long title has the whole width.

The home page has a layout of its own. The apps' interface has rules of its own too (the card, the
dock, the search box, a picked star): they're in AGENTS.md, under Demo apps.

## Which piece

**Surfaces.** Four, by what is behind them:

- `<Card>` on a page, with a `<CardTitle>`. `<LinkCard>` when the whole card is a link.
  - `flush` when its table, list or picture reaches its edges. What doesn't goes in a `<CardBody>`.
  - `size="lg"`, on the card and its title, for one that holds most of its page: a question and
    its answers, a lab to assign.
  - `asChild` when the card is a form or a section itself. Never a `PANEL` of the page's own.
- `WELL` for a box set into a card or a page: code, a citation, a key to copy.
- `GLASS` for anything over a drawing, and `MENU` for what opens from a button.
- `LABEL_GLASS` for a few words on a drawing, and `ON_THE_SKY` for words with no glass.

**Buttons.** `<Button>`, or `<Button asChild>` around a link. A button does something or goes
somewhere worth a button; a link in a sentence is `LINK`. In a paragraph or a `List` it is
underlined: its color alone doesn't tell it from the words around it.

- By weight: `main` (purple) for the one thing most worth doing, at most one to a card or a page;
  `plain` (the default); `quiet` for the least; `danger` for what can't be undone, asked once more.
- By size: `sm` in a card's corner, `md` by default, `lg` for a page's own and a form's, `xl` for
  the home page's one. `icon-sm`, `icon` and `icon-lg` are a button of one icon, as tall as `sm`,
  `md` and `lg`, so they share a row. Each needs an `aria-label`.
- Over a drawing: `PLAIN_BUTTON`, `CHIP`, `ICON_BUTTON`, `ROUND_BUTTON`, and `ROW_BUTTON` for a
  row of a list.

**Controls** (`ui/controls.tsx`). `SEGMENTS` with `segment()` to choose one of a few, `<Tabs>`
when the choice swaps what's under it, `<ToggleButton>` for on and off, `<Slider>` for an amount,
`SELECT` for one of many. In a form that last one is a `<Select>`.

**A setting that needs a sentence** is a `<Switch>`. Its `label` and `note` say what turning it on
does, and read the same whichever way it's set: only the switch moves.

- Write the label as an instruction ("Ask for student names"), and the note as what happens then
  ("Students type their name to start, so you see who finished").
- Never describe how things are while it's off. If off isn't plain, end the note with "When this is
  off, …".
- What only matters once it's on goes inside it, and shows only then.

**Forms.** `<Field>` around an `<Input>`, a `<Select>`, a `<DatePicker>` or a `<Textarea>`: it gives the label, a
few words beside it (`hint`), a sentence under the field (`note`) and the error (`problem`). A form's
button is `lg`, as tall as its fields. Why it didn't go is a `<Problem>` beside it. A day is a
`<DatePicker>`, never an `<input type="date">`, whose calendar is the browser's own.

**Values.** `<Facts>` for a list of them, `<Table>` for rows to compare. Rows with a picture or
buttons in them, too full for a table on a phone, are a list under `LIST_HEAD`, each a `LIST_ROW`
(`ui/table.tsx`). A value names its source on hover (`<Sourced>`).

**Telling someone something.** `<Message>`: why there's nothing to show, what failed
(`tone="error"`), what was done (`tone="done"`), and `inset` only inside a card. `<Note>` for an
aside in text.

**Code.** `<Code>` in a line, `CodeBox` (`components/docs/`) for a block, `JsonTree` (there too) for a
whole API answer, which folds.

## Text

| Name        | Size     | For                                         |
| ----------- | -------- | ------------------------------------------- |
| `text-2xs`  | 11       | a badge, a count, an axis; never a sentence |
| `text-xs`   | 13       | labels, hints, a table's head               |
| `text-sm`   | 14       | controls, tables, text in a card            |
| `text-md`   | 15       | a card's title, long text in the docs       |
| `text-base` | 16       | a page's text                               |
| `text-lg`   | 17       | the paragraph under a page's title          |
| `text-xl`   | 20       | a panel's heading, an `lg` card's           |
| `text-2xl`  | 24       | a section's heading, a figure in a tile     |
| `text-3xl`  | 27       | what an app's card is about                 |
| `text-4xl`  | 30 to 44 | a page's title                              |
| `text-5xl`  | 32 to 64 | the home page's title                       |

- **Three weights:** regular, `font-semibold`, and `heading`, the titles' own face.
- **Three colors:** `text-foreground`, `text-foreground/85` for long text, and
  `text-muted-foreground` for what's secondary.
- **Sentence case everywhere:** titles, buttons, labels, table heads. No capitals, no spaced
  letters.
- Values are in the site's own face. Monospace is for code, and for values in full.

## Color

Black, white, and one purple. Surfaces are neutral, never tinted purple, and nothing glows.

- **Purple** (`nebula`) is for the main button, links (`nebula-soft`), and what's on or chosen.
- **`warm`** is a caution. **`destructive`** is an error, or what can't be undone.
- **`cool`** is a second series in a chart. `chart-1` to `chart-5` are one measure, light to dark.
- **In a class's results,** purple is right and `warm` is wrong. Red would read as an error.
- **`habitable`**, the one green, is only for the habitable zone.
- A sky is true black. Colors inside a drawing are the data's, and aren't part of this.

Never by color alone: an error also says it is one, and a chosen row is also marked for a screen
reader (`aria-current`, `aria-pressed`).

## Not covered yet

The labs' frame (`components/labs/shell/`) and the scale lab's drawing (`components/apps/scale/`)
keep looks of their own, the older purple-tinted glass among them, while the labs' design is being
worked out. The check skips them. So it does the logo and the home page's film.
