import { Link, createFileRoute } from "@tanstack/react-router";
import { ContentPage, PageHeading, PageSection } from "#/components/layout/ContentPage";
import { LINK } from "#/components/ui/looks";
import { List } from "#/components/ui/prose";
import { pageHead, siteUrl } from "#/lib/site";
import { breadcrumbs } from "#/lib/structured-data";

// What works and what doesn't in the labs for someone with a disability, for the students who do
// them and the instructors who choose them. It claims no conformance: nobody with a disability,
// and no auditor, has tested the labs.
//
// Every statement describes what the code does, so change the page with the code (AGENTS.md,
// Classroom, Accessibility), and move CHECKED when the labs are checked again.
const CHECKED = "December 30, 2026";

export const Route = createFileRoute("/accessibility")({
  head: () =>
    pageHead({
      title: "Accessibility of the labs | Arcosmos",
      description:
        "What works and what doesn't in Arcosmos's astronomy labs with a keyboard, a screen reader, zoom or reduced motion, how it was checked, and who to tell about a problem.",
      canonical: siteUrl("/accessibility"),
      structuredData: [breadcrumbs([{ name: "Accessibility", url: siteUrl("/accessibility") }])],
    }),
  component: AccessibilityPage,
});

function AccessibilityPage() {
  return (
    <ContentPage width="text">
      <PageHeading title="Accessibility of the labs">
        <p className="text-sm text-muted-foreground">Last checked {CHECKED}</p>
        <p>
          We want every student to be able to do the labs. We build them to the Web Content
          Accessibility Guidelines (WCAG) 2.2, level AA, and test them ourselves. No one who relies
          on a screen reader has tested them yet, and no outside auditor has, so we don't claim that
          they conform.
        </p>
        <p>
          This page is about the four labs open now (the Hertzsprung–Russell diagram, the habitable
          zone, Kepler's third law and what planets are made of) and the pages around them: a
          class's link, the report, and an instructor's dashboard.
        </p>
      </PageHeading>

      <PageSection id="works" title="What works">
        <List>
          <li>
            <Term>A keyboard alone.</Term> Every step of every lab can be done without a mouse. To
            pick a star or a planet, press Pick with the keyboard: arrow keys move a cursor over the
            chart, and Enter picks what's nearest. To select a group, press Draw a box: arrow keys
            move the box, Shift with the arrow keys sizes it, and Enter keeps it. Planets on their
            orbits, and those to sort, are marked with buttons.
          </li>
          <li>
            <Term>A mouse without dragging.</Term> A box can be drawn with two clicks, one at each
            of two opposite corners.
          </li>
          <li>
            <Term>The drawings in words.</Term> On each step, The drawing in words says what the
            chart shows: its axes, its lines and bands, and where the stars or planets crowd. As the
            cursor or a box moves, its place is given as text for a screen reader.
          </li>
          <li>
            <Term>Feedback.</Term> A new step takes the focus and gives its number and title.
            Whether an answer is right, and what's missing, is given as text and announced.
          </li>
          <li>
            <Term>Zoom and small screens.</Term> The labs work at 200% zoom and in a window 320
            pixels wide, with the question beside the drawing or under it.
          </li>
          <li>
            <Term>Color and motion.</Term> No question depends on telling colors apart. Where
            planets move along their orbits, a button pauses them. With reduced motion turned on in
            your system, they stand still until you press Play, or altogether, and panels appear
            without sliding.
          </li>
        </List>
      </PageSection>

      <PageSection id="limits" title="What doesn't work yet">
        <List>
          <li>
            <Term>The charts take patience without sight.</Term> They hold thousands of points. The
            words say roughly where they crowd, not what a sighted student sees at a glance, and
            finding a star with the cursor takes many key presses.
          </li>
          <li>
            <Term>Screen readers.</Term> We checked what the browser passes to a screen reader, but
            haven't listened to one. On a chart, a screen reader has to pass the arrow keys through
            to the page. The charts ask it to, and it may need switching by hand.
          </li>
          <li>
            <Term>Touch with a screen reader.</Term> On a phone or tablet, picking on a chart needs
            a tap on the chart itself or a keyboard. The search box finds a star or a planet by name
            without either.
          </li>
          <li>
            <Term>The printed report.</Term> It has headings and plain text, but whether a PDF saved
            from it keeps them depends on the browser.
          </li>
          <li>
            <Term>The box plots on the instructor's dashboard.</Term> The boxes a class drew are
            shown as a picture. The list under it gives how many drew each kind of box, not where.
          </li>
          <li>
            <Term>The rest of Arcosmos.</Term> The free apps share the labs' charts, but we haven't
            checked them, or the rest of the site, in the same way.
          </li>
        </List>
      </PageSection>

      <PageSection id="checked" title="How we checked">
        <p>
          We did every activity of the four labs from its first question to its report with a
          keyboard alone, in Chrome on Windows, and read the text and names Chrome gives a screen
          reader. We measured the contrast of text, tried the pages at 200% zoom, in a window 320
          pixels wide and with reduced motion, and ran axe, an automatic checker, on every page.
          Automatic checkers find only some problems.
        </p>
      </PageSection>

      <PageSection id="contact" title="If something is in your way">
        <p>
          <Link to="/contact" className={LINK}>
            Write to us
          </Link>{" "}
          with the lab, the step, and what you use to read the page. If you're a student with a
          deadline, tell your instructor too: they can give you another way to do the step while we
          fix it. If you're an instructor who needs more than this page says before you assign a
          lab, ask us.
        </p>
      </PageSection>
    </ContentPage>
  );
}

/** A lead-in to a list item, as the privacy policy writes them. */
function Term({ children }: { children: React.ReactNode }) {
  return <strong className="font-semibold text-foreground">{children}</strong>;
}
