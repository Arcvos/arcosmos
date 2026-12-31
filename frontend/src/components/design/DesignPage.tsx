// Every part of the design system as it really is: the page imports what the site uses and shows
// it, so it can't fall behind the code. Sizes and colors are read back from the browser, not
// written here. DESIGN.md says which part to use when.
import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowRightIcon,
  CopyIcon,
  DownloadIcon,
  EllipsisIcon,
  MinusIcon,
  OrbitIcon,
  PlusIcon,
  SparklesIcon,
  XIcon,
} from "lucide-react";
import { cn } from "cn";
import { CardPart, Tile, Tiles } from "#/components/apps/viewport/card";
import { CodeBox } from "#/components/docs/CodeBox";
import { JsonTree } from "#/components/docs/JsonTree";
import { CONTENTS_HEADING, CONTENTS_LINK, CONTENTS_LIST } from "#/components/docs/Contents";
import { Method, Status } from "#/components/docs/http";
import { ContentPage, PageHeading, PageSection } from "#/components/layout/ContentPage";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "#/components/ui/accordion";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Card, CardBody, CardTitle, IconTile, LinkCard } from "#/components/ui/card";
import { segment, SEGMENTS, SELECT, Slider, Switch, ToggleButton } from "#/components/ui/controls";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { Facts, FINE_PRINT, GroupLabel } from "#/components/ui/facts";
import { DatePicker } from "#/components/ui/date-picker";
import { Field, Input, Select } from "#/components/ui/input";
import {
  CHIP,
  GLASS,
  ICON_BUTTON,
  LABEL_GLASS,
  LINK,
  LINK_BUTTON,
  LINK_PANEL,
  ON_THE_SKY,
  ROUND_BUTTON,
  ROW_BUTTON,
  WELL,
} from "#/components/ui/looks";
import { Message, Problem } from "#/components/ui/message";
import { Code, ExternalLink, List, Note } from "#/components/ui/prose";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "#/components/ui/sheet";
import {
  LIST_HEAD,
  LIST_ROW,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#/components/ui/tabs";
import { Textarea } from "#/components/ui/textarea";

const SECTIONS = [
  ["layouts", "Layouts"],
  ["color", "Color"],
  ["type", "Type"],
  ["surfaces", "Surfaces and corners"],
  ["buttons", "Buttons and links"],
  ["fields", "Fields and choices"],
  ["values", "Values"],
  ["messages", "Messages"],
  ["text", "Text"],
  ["drawing", "Over a drawing"],
] as const;

export default function DesignPage() {
  return (
    <ContentPage width="text" aside={<SectionList />}>
      <PageHeading eyebrow="Development only" title="Design system">
        <p>
          The parts every page is made of, as the site itself draws them. <Code>DESIGN.md</Code>{" "}
          says which to use when, <Code>styles.css</Code> names the values, and{" "}
          <Code>pnpm check:design</Code> holds every page to them.
        </p>
      </PageHeading>
      <Layouts />
      <Colors />
      <Type />
      <Surfaces />
      <Buttons />
      <Fields />
      <Values />
      <Messages />
      <TextParts />
      <OverADrawing />
    </ContentPage>
  );
}

function SectionList() {
  return (
    <nav
      aria-label="On this page"
      className="top-[calc(var(--header-height)+2rem)] hidden h-fit flex-col gap-3 text-sm lg:sticky lg:flex"
    >
      <span className={CONTENTS_HEADING}>On this page</span>
      <ul className={CONTENTS_LIST}>
        {SECTIONS.map(([id, title]) => (
          <li key={id}>
            <a href={`#${id}`} className={CONTENTS_LINK}>
              {title}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** What the browser gives an element, once it's drawn. */
function useDrawn<T extends HTMLElement>(read: (style: CSSStyleDeclaration) => string) {
  const ref = useRef<T>(null);
  const [value, setValue] = useState("");
  useEffect(() => {
    if (ref.current) setValue(read(getComputedStyle(ref.current)));
    // Read once: nothing here changes after it's drawn.
  }, []);
  return [ref, value] as const;
}

/** A group of things in a section, under its name. */
function Group({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2.5">
      <GroupLabel>{name}</GroupLabel>
      {children}
    </div>
  );
}

const Row = ({ children }: { children: React.ReactNode }) => (
  <div className="flex flex-wrap items-center gap-3">{children}</div>
);

// --- Layouts --------------------------------------------------------------------------------

const LAYOUTS = [
  {
    name: "ContentPage",
    file: "components/layout/ContentPage.tsx",
    for: "Anything to read, fill in or look up in a table.",
    example: <Link to="/pricing">Pricing</Link>,
  },
  {
    name: "Viewport",
    file: "components/apps/viewport/",
    for: "An app that draws something, which takes the screen.",
    example: <Link to="/apps/milky-way">The Milky Way map</Link>,
  },
  {
    name: "AppShell",
    file: "components/apps/AppLayout.tsx",
    for: "An app with nothing to draw: a list, a form.",
    example: <Link to="/apps/resolve">The batch resolver</Link>,
  },
  {
    name: "LabFrame",
    file: "components/labs/shell/",
    for: "A lab's activity, which takes the whole window.",
    example: <Link to="/labs">The labs</Link>,
  },
  {
    name: "ClassroomPage",
    file: "components/classroom/ClassroomPage.tsx",
    for: "A page of the professors' dashboard, under a header of its own.",
    example: <Link to="/classroom">Your classes</Link>,
  },
  {
    name: "Cover",
    file: "components/classroom/Cover.tsx",
    for: "One thing to do with a lab, in a card beside its drawing.",
    example: <Link to="/classroom/labs">A lab to assign</Link>,
  },
];

function Layouts() {
  return (
    <PageSection id="layouts" title="Layouts">
      <p>Every page is one of these. Start from the one that fits, not from a blank page.</p>
      <Card flush>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Layout</TableHead>
              <TableHead>For</TableHead>
              <TableHead>See it</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {LAYOUTS.map((l) => (
              <TableRow key={l.name}>
                <TableCell>
                  <span className="font-semibold">{l.name}</span>
                  <span className="block font-mono text-2xs text-muted-foreground">{l.file}</span>
                </TableCell>
                <TableCell className="whitespace-normal">{l.for}</TableCell>
                <TableCell className="[&_a]:text-nebula-soft [&_a]:hover:underline">
                  {l.example}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </PageSection>
  );
}

// --- Color ----------------------------------------------------------------------------------

const COLORS: { name: string; fill: string; use: string }[] = [
  { name: "background", fill: "bg-background", use: "The page" },
  { name: "card", fill: "bg-card", use: "A card on it" },
  { name: "popover", fill: "bg-popover", use: "A menu, a sheet" },
  { name: "glass", fill: "bg-glass", use: "Over a drawing" },
  { name: "muted", fill: "bg-muted", use: "A control at rest" },
  { name: "secondary", fill: "bg-secondary", use: "A control that's on" },
  { name: "accent", fill: "bg-accent", use: "A control hovered" },
  { name: "nebula", fill: "bg-nebula", use: "The main action, “on”" },
  { name: "nebula-soft", fill: "bg-nebula-soft", use: "Links, small icons" },
  { name: "cool", fill: "bg-cool", use: "A second series" },
  { name: "warm", fill: "bg-warm", use: "A caution" },
  { name: "destructive", fill: "bg-destructive", use: "An error" },
  { name: "habitable", fill: "bg-habitable", use: "The habitable zone" },
];

function Colors() {
  return (
    <PageSection id="color" title="Color">
      <p>
        Black, white and one purple. Grey is always white at a low opacity, never tinted. Purple
        marks what's most worth doing, what's on, and links.
      </p>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {COLORS.map((c) => (
          <li key={c.name} className="flex flex-col gap-1.5">
            <span className={cn("h-14 rounded-xl border", c.fill)} />
            <span className="font-mono text-xs text-foreground">{c.name}</span>
            <span className={FINE_PRINT}>{c.use}</span>
          </li>
        ))}
      </ul>
      <Group name="Text">
        <p className="text-foreground">foreground: titles, names and values</p>
        <p className="text-foreground/85">foreground/85: text to read</p>
        <p className="text-muted-foreground">
          muted-foreground: labels, hints, what can be skipped
        </p>
      </Group>
    </PageSection>
  );
}

// --- Type -----------------------------------------------------------------------------------

const SIZES = [
  ["text-2xs", "A badge, a count, an axis"],
  ["text-xs", "Labels, hints, a table's head"],
  ["text-sm", "Controls, tables, text in a card"],
  ["text-md", "A card's title"],
  ["text-base", "A page's text"],
  ["text-lg", "Under a page's title"],
] as const;

const HEADINGS = [
  ["heading text-xl", "A sheet, or a card that is most of its page"],
  ["heading text-2xl", "A section"],
  ["heading text-3xl", "An app's card"],
  ["heading text-4xl", "A page's title"],
  ["heading text-5xl", "The home page"],
] as const;

function TypeRow({ name, sample }: { name: string; sample: string }) {
  const [ref, drawn] = useDrawn<HTMLSpanElement>((s) => `${Math.round(parseFloat(s.fontSize))}px`);
  return (
    <li className="flex items-baseline justify-between gap-6 border-b py-3 last:border-0">
      <span ref={ref} className={cn("min-w-0 text-foreground", name)}>
        {sample}
      </span>
      <span className="shrink-0 font-mono text-2xs text-muted-foreground">
        {name} {drawn}
      </span>
    </li>
  );
}

function Type() {
  return (
    <PageSection id="type" title="Type">
      <p>
        Headings are Archivo, in sentence case. Everything else is IBM Plex Sans, at its regular
        weight or <span className="font-semibold text-foreground">semibold</span>. JetBrains Mono is
        for code and values in full.
      </p>
      <ul className="flex flex-col">
        {[...SIZES, ...HEADINGS].map(([name, sample]) => (
          <TypeRow key={name} name={name} sample={sample} />
        ))}
      </ul>
    </PageSection>
  );
}

// --- Surfaces -------------------------------------------------------------------------------

const CORNERS = [
  ["rounded-sm", "Code"],
  ["rounded-md", "A label"],
  ["rounded-lg", "Buttons, fields"],
  ["rounded-xl", "Tiles, menus, wells"],
  ["rounded-2xl", "Cards"],
] as const;

function Corner({ name, use }: { name: string; use: string }) {
  const [ref, drawn] = useDrawn<HTMLSpanElement>((s) => s.borderTopLeftRadius);
  return (
    <li className="flex flex-col gap-1.5">
      <span ref={ref} className={cn("h-14 border border-input bg-muted", name)} />
      <span className="font-mono text-xs text-foreground">
        {name.slice("rounded-".length)} {drawn}
      </span>
      <span className={FINE_PRINT}>{use}</span>
    </li>
  );
}

function Surfaces() {
  return (
    <PageSection id="surfaces" title="Surfaces and corners">
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardTitle as="h3" text="One thing: its heading, its text, its buttons.">
            Card
          </CardTitle>
          <div className={cn(WELL, "px-4 py-3 text-sm text-muted-foreground")}>
            WELL, a box set into it
          </div>
        </Card>
        <Link to="/apps" className={LINK_PANEL}>
          <LinkCard icon={OrbitIcon} title="LinkCard">
            A card that is a link. The whole of it is the link.
          </LinkCard>
        </Link>
      </div>
      <Card flush>
        <CardBody>
          <CardTitle
            as="h3"
            size="lg"
            text="Its table, its list or its picture reaches the card's edges. The rest is in a CardBody, which keeps its space."
          >
            A flush card, with the larger title
          </CardTitle>
        </CardBody>
        <ul className="divide-y border-t">
          <li className={LIST_ROW}>A row</li>
          <li className={LIST_ROW}>Another</li>
        </ul>
      </Card>
      <ul className="grid grid-cols-3 gap-3 sm:grid-cols-5">
        {CORNERS.map(([name, use]) => (
          <Corner key={name} name={name} use={use} />
        ))}
      </ul>
    </PageSection>
  );
}

// --- Buttons --------------------------------------------------------------------------------

function Buttons() {
  return (
    <PageSection id="buttons" title="Buttons and links">
      <Group name="Weights: one main to a card or a page">
        <Row>
          <Button variant="main">
            Main
            <ArrowRightIcon />
          </Button>
          <Button>Plain</Button>
          <Button variant="quiet">Quiet</Button>
          <Button variant="danger">Danger</Button>
          <Button disabled>Disabled</Button>
        </Row>
      </Group>
      <Group name="Sizes">
        <Row>
          <Button size="sm">sm</Button>
          <Button size="icon-sm" aria-label="icon-sm">
            <EllipsisIcon />
          </Button>
          <Button>md</Button>
          <Button size="icon" aria-label="icon">
            <EllipsisIcon />
          </Button>
          <Button size="lg">lg</Button>
          <Button size="icon-lg" aria-label="icon-lg">
            <EllipsisIcon />
          </Button>
          <Button size="xl">xl</Button>
        </Row>
      </Group>
      <Group name="Looks for an element of its own">
        <Row>
          <button type="button" className={CHIP}>
            CHIP
          </button>
          <button type="button" className={ICON_BUTTON} aria-label="ICON_BUTTON">
            <PlusIcon />
          </button>
          <button type="button" className={ROUND_BUTTON} aria-label="ROUND_BUTTON">
            <XIcon />
          </button>
          <button type="button" className={LINK_BUTTON}>
            LINK_BUTTON
          </button>
        </Row>
        <button type="button" className={ROW_BUTTON}>
          <span>ROW_BUTTON</span>
          <span className="text-muted-foreground">what it is</span>
        </button>
      </Group>
      <p>
        A{" "}
        <Link to="/docs/api" className={LINK}>
          LINK
        </Link>{" "}
        in a line of text, and one to{" "}
        <ExternalLink href="https://simbad.cds.unistra.fr/simbad/">another site</ExternalLink>.
      </p>
      <Row>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button>Open a menu</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuItem>
              <CopyIcon />
              Copy
            </DropdownMenuItem>
            <DropdownMenuItem>
              <DownloadIcon />
              Download
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem>Something else</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Sheet>
          <SheetTrigger asChild>
            <Button>Open a sheet</Button>
          </SheetTrigger>
          <SheetContent>
            <SheetHeader>
              <SheetTitle>A sheet</SheetTitle>
              <SheetDescription>
                More of something the page shows, without leaving it.
              </SheetDescription>
            </SheetHeader>
          </SheetContent>
        </Sheet>
      </Row>
    </PageSection>
  );
}

// --- Fields ---------------------------------------------------------------------------------

function Fields() {
  const [scale, setScale] = useState("Linear");
  const [on, setOn] = useState(true);
  const [step, setStep] = useState(4);
  const [asked, setAsked] = useState(true);
  const [day, setDay] = useState("");
  return (
    <PageSection id="fields" title="Fields and choices">
      <div className="grid gap-5 sm:grid-cols-2">
        <Card>
          <Field id="design-email" label="Field" hint="A hint, if it needs one">
            <Input id="design-email" placeholder="Input" />
          </Field>
          <Field id="design-bad" label="With a problem" problem="What's wrong, and what to do.">
            <Input id="design-bad" aria-invalid defaultValue="Not right" />
          </Field>
          <Field
            id="design-select"
            label="One of a list"
            note="A note: what it's for, or what leaving it empty does."
          >
            <Select id="design-select" aria-describedby="design-select-note">
              <option>Select</option>
              <option>Another choice</option>
            </Select>
          </Field>
          <Field id="design-date" label="A day">
            <DatePicker id="design-date" value={day} onChange={setDay} />
          </Field>
          <Field id="design-message" label="More than a line">
            <Textarea id="design-message" placeholder="Textarea" />
          </Field>
          <Row>
            <Button variant="main" size="lg">
              Save
            </Button>
            <Problem>A Problem: why it didn't go.</Problem>
          </Row>
        </Card>
        <Card>
          <div className={SEGMENTS} role="group" aria-label="Scale">
            {["Linear", "Log"].map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={s === scale}
                onClick={() => setScale(s)}
                className={segment(s === scale)}
              >
                {s}
              </button>
            ))}
          </div>
          <Row>
            <ToggleButton on={on} onClick={() => setOn(!on)}>
              ToggleButton
            </ToggleButton>
            <ToggleButton on={!on} onClick={() => setOn(!on)}>
              Another
            </ToggleButton>
          </Row>
          <Slider
            label="Slider"
            steps={11}
            step={step}
            onStep={setStep}
            value={`${step * 10} light-years`}
          />
          <select className={SELECT} aria-label="SELECT">
            <option>SELECT, for more than five</option>
            <option>Another choice</option>
          </select>
        </Card>
      </div>
      <Switch
        on={asked}
        onChange={setAsked}
        label="Show the Sun's planets"
        note="Draws their orbits over this system's, at the same scale. (A Switch's words say what turning it on does, and don't change with it.)"
      >
        <p>What only matters once it's on shows here.</p>
      </Switch>
      <Tabs defaultValue="first">
        <TabsList>
          <TabsTrigger value="first">Tabs</TabsTrigger>
          <TabsTrigger value="second" count={12}>
            With a count
          </TabsTrigger>
        </TabsList>
        <TabsContent value="first">
          A page's parts, one at a time. In a card, SEGMENTS do this.
        </TabsContent>
        <TabsContent value="second">Twelve of something.</TabsContent>
      </Tabs>
    </PageSection>
  );
}

// --- Values ---------------------------------------------------------------------------------

/** The columns the list's head and its rows share, from the width they fit. */
const LIST_COLUMNS = "sm:grid sm:grid-cols-[minmax(0,1fr)_9rem_8rem] sm:items-center sm:gap-4";

function Values() {
  return (
    <PageSection id="values" title="Values">
      <p>
        A value has its unit, its uncertainty under it, and its source on hover. It is in the site's
        own type, never monospace.
      </p>
      <Card>
        <Facts
          facts={[
            { label: "Temperature", value: "3690 K", extra: "± 54", source: "Its catalog" },
            { label: "Radius", value: "788 R☉", extra: "± 54", source: "Its paper" },
            { label: "Parallax", value: "5.8 mas", extra: "± 0.4", swatch: "var(--color-warm)" },
          ]}
        />
      </Card>
      <Card flush>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Star</TableHead>
              <TableHead>Type</TableHead>
              <TableHead numeric>Distance (ly)</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell className="font-semibold">Proxima Centauri</TableCell>
              <TableCell>
                <Badge variant="outline">outline</Badge>
              </TableCell>
              <TableCell numeric>4.24646 ± 0.00031</TableCell>
            </TableRow>
            <TableRow>
              <TableCell className="font-semibold">Barnard's star</TableCell>
              <TableCell>
                <Badge variant="outline">outline</Badge>
              </TableCell>
              <TableCell numeric>5.96238 ± 0.00050</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </Card>
      <p>
        Rows with more in them than a table's cells, such as a picture and buttons, are a list that
        lines up as a table does, and stacks on a phone.
      </p>
      <Card flush>
        <div aria-hidden="true" className={cn(LIST_HEAD, "hidden", LIST_COLUMNS)}>
          <span>LIST_HEAD</span>
          <span>Distance</span>
        </div>
        <ul className="divide-y">
          {[
            ["Sirius", "8.6 light-years"],
            ["Vega", "25 light-years"],
          ].map(([name, distance]) => (
            <li key={name} className={cn(LIST_ROW, "flex flex-col gap-2", LIST_COLUMNS)}>
              <span className="flex items-center gap-3">
                <IconTile>
                  <SparklesIcon />
                </IconTile>
                <span className="text-md font-semibold">{name}</span>
              </span>
              <span>{distance}</span>
              <span className="flex gap-2 sm:justify-end">
                <Button size="icon-sm" aria-label={`Copy ${name}`}>
                  <CopyIcon />
                </Button>
                <Button size="sm">Open</Button>
              </span>
            </li>
          ))}
        </ul>
      </Card>
      <Row>
        <Badge variant="main">main</Badge>
        <Badge>plain</Badge>
        <Badge variant="outline">outline</Badge>
        <Badge variant="warn">warn</Badge>
        <Method method="GET" />
        <Method method="POST" />
        <Method method="DELETE" />
        <Status status="200" />
        <Status status="300" />
        <Status status="404" />
        <Status status="500" />
        <IconTile>
          <SparklesIcon />
        </IconTile>
      </Row>
    </PageSection>
  );
}

// --- Messages -------------------------------------------------------------------------------

function Messages() {
  return (
    <PageSection id="messages" title="Messages">
      <Message title="Why there's nothing to show">
        <p>Then what to do about it, with a way to do it.</p>
        <Button size="sm">Try another</Button>
      </Message>
      <Message tone="error" title="What failed">
        <p>And whether trying again may help.</p>
      </Message>
      <Card>
        <Message inset tone="done" title="What was done, inside a card" />
      </Card>
    </PageSection>
  );
}

// --- Text -----------------------------------------------------------------------------------

/** An answer for JsonTree to fold. */
const ANSWER = {
  data: { canonical_name: "Vega", measurements: [{ quantity: "parallax", value: 130.23 }] },
};

function TextParts() {
  return (
    <PageSection id="text" title="Text">
      <p>
        A page's text, in a PageSection. A name in it reads as <Code>source_id</Code>.
      </p>
      <List>
        <li>A list, each item a line or two.</li>
        <li>Another.</li>
      </List>
      <Note>A remark set off from the text: a caveat, or what to do instead.</Note>
      <CodeBox
        lang="ts"
        label="Copy the example"
        code={`const star = await astro.objects.get("Betelgeuse");`}
      />
      <JsonTree value={ANSWER} label="Example answer" title={<Status status="200" />} />
      <Accordion type="single" collapsible>
        <AccordionItem value="a">
          <AccordionTrigger>A question, folded</AccordionTrigger>
          <AccordionContent>Its answer.</AccordionContent>
        </AccordionItem>
        <AccordionItem value="b">
          <AccordionTrigger>Another</AccordionTrigger>
          <AccordionContent>Its answer.</AccordionContent>
        </AccordionItem>
      </Accordion>
    </PageSection>
  );
}

// --- Over a drawing -------------------------------------------------------------------------

function OverADrawing() {
  return (
    <PageSection id="drawing" title="Over a drawing">
      <p>
        The same parts on glass. An app gets its search box, card and dock from the Viewport and its
        panel, so it writes only what goes in the card.
      </p>
      <Card
        flush
        className="relative min-h-96 flex-row p-4"
        // Its right side, past the title the picture has at its left.
        style={{ background: "url(/share/nearest-stars.jpg) right 40% / 215%" }}
      >
        <div className={cn(GLASS, "flex h-fit w-72 flex-col gap-4 rounded-2xl p-5 text-sm")}>
          <div className="flex flex-col gap-1">
            <span className="heading text-3xl">Betelgeuse</span>
            <span className={FINE_PRINT}>Red supergiant</span>
          </div>
          <Tiles label="What to do">
            <Tile kind="main">
              <SparklesIcon />
              Main tile
            </Tile>
            <Tile>
              <OrbitIcon />
              Tile
            </Tile>
          </Tiles>
          <CardPart label="A CardPart">
            <p className={FINE_PRINT}>One group of the app's own controls.</p>
          </CardPart>
        </div>
        <div className="absolute right-4 bottom-4 flex items-center gap-2">
          <button type="button" className={ICON_BUTTON} aria-label="Zoom out">
            <MinusIcon />
          </button>
          <span className={cn(LABEL_GLASS, "px-2 py-1 text-xs font-semibold")}>LABEL_GLASS</span>
        </div>
        <p className={cn(ON_THE_SKY, "absolute top-4 right-4 text-sm font-semibold")}>ON_THE_SKY</p>
      </Card>
    </PageSection>
  );
}
