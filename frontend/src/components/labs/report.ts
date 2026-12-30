// An activity as a page to print or save as a PDF: a student's answers to hand in, or the
// instructor's key. A document of its own, black on white, printed from a hidden frame, so
// it doesn't depend on how the site prints.
import { asks, promptOf, type Activity, type Outcome } from "./engine";

function escape(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const VERDICTS: Record<Outcome["verdict"], string> = {
  correct: "Correct",
  incorrect: "Not correct",
  revealed: "Prediction, compared with the data",
  recorded: "Written answer",
};

const STYLE = `
  @page { margin: 18mm; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px; color: #111; background: #fff;
    font: 11pt/1.45 Georgia, "Times New Roman", serif; }
  h1 { font-size: 18pt; margin: 0 0 2pt; }
  h2 { font-size: 12pt; margin: 0 0 4pt; }
  h3 { margin: 0; }
  p { margin: 0 0 5pt; }
  .meta { color: #444; font-size: 10pt; margin-bottom: 14pt; }
  .meta span { margin-right: 14pt; }
  section { border-top: 1px solid #bbb; padding: 9pt 0 5pt; break-inside: avoid; }
  h3.label { font: 700 8pt/1.3 Arial, Helvetica, sans-serif; letter-spacing: 0.08em;
    text-transform: uppercase; color: #555; margin: 6pt 0 1pt; }
  .answer { white-space: pre-wrap; }
  .none { color: #595959; font-style: italic; }
  ul { margin: 0 0 5pt; padding-left: 16pt; }
  a { color: #111; word-break: break-all; font-size: 8.5pt; }
  footer { border-top: 1px solid #bbb; margin-top: 10pt; padding-top: 6pt; color: #555;
    font-size: 8.5pt; }
`;

/** What a report says of its lab, besides the activity itself. */
export interface ReportSource {
  /** The lab, as the document's title names it: "H–R diagram". */
  lab: string;
  /** A sentence after the activity's summary: what it is an activity on, and the textbook. */
  about: string;
  /** The footer: where every count and value came from. */
  data: string;
  /** Each step's instrument as a link: the page it opens shows what the student saw. */
  stepUrl: (index: number) => string;
}

/**
 * The report as an HTML document. With `outcomes`, a student's: each step's question, their
 * answer and how it came out. With `keys` (each step's full answer, by step id), the
 * instructor's key. A step that asks nothing is left out, the others keeping their numbers.
 */
export function reportHtml<S, D>({
  activity,
  situation = null,
  situationAt,
  source,
  outcomes,
  keys,
  student,
  date,
}: {
  activity: Activity<S, D>;
  /** What the instrument shows, for the steps whose text takes its numbers from it; a key has none. */
  situation?: S | null;
  /** The situation as a step's own state sets it, where the steps' text reads that too. */
  situationAt?: (state: D) => S | null;
  source: ReportSource;
  outcomes?: Record<string, Outcome>;
  keys?: Record<string, string>;
  student?: string;
  /** When it was made, as it should be printed. */
  date: string;
}) {
  const steps = activity.steps.map((step, i) => {
    const { question } = step;
    if (question.kind === "look") return "";
    const paragraphs = promptOf(step, situationAt ? situationAt(step.state) : situation);
    const prompt =
      paragraphs.length > 0
        ? paragraphs.map((p) => `<p>${escape(p)}</p>`).join("")
        : `<p class="none">The page gives this step's text, with its own numbers.</p>`;
    const outcome = outcomes?.[step.id];
    const options =
      question.kind === "choice"
        ? `<ul>${question.options.map((o) => `<li>${escape(o)}</li>`).join("")}</ul>`
        : "";
    const body = keys
      ? `<h3 class="label">Full answer</h3><p>${escape(keys[step.id] ?? "")}</p>
         <h3 class="label">What the page tells the student</h3>
         <p>${escape(typeof step.explain === "string" ? step.explain : "An explanation with the numbers the student's own page gives.")}</p>`
      : outcome
        ? `<h3 class="label">Answer</h3><p class="answer">${escape(outcome.answer)}</p>
           <h3 class="label">${escape(VERDICTS[outcome.verdict])}${outcome.attempts > 1 ? ` · ${outcome.attempts} tries` : ""}</h3>
           <p>${escape(outcome.feedback)}</p>
           ${outcome.explain ? `<p>${escape(outcome.explain)}</p>` : ""}`
        : `<h3 class="label">Answer</h3><p class="none">Not answered.</p>`;
    const url = escape(source.stepUrl(i));
    return `<section>
      <h2>${i + 1}. ${escape(step.title)}</h2>
      ${prompt}
      <p><strong>${escape(question.ask)}</strong></p>
      ${options}
      ${body}
      <h3 class="label">The page</h3>
      <p><a href="${url}">${url}</a></p>
    </section>`;
  });
  const asking = activity.steps.filter(asks);
  const answered = asking.filter((s) => outcomes?.[s.id] !== undefined).length;
  const meta = keys
    ? `<span>Instructor's key</span><span>${escape(date)}</span>`
    : `<span>Name: ${student?.trim() ? escape(student.trim()) : "____________________"}</span>
       <span>${escape(date)}</span>
       <span>${answered} of ${asking.length} questions answered</span>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escape(activity.title)}${keys ? " (key)" : ""} | ${escape(source.lab)} | Arcosmos</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<h1>${escape(activity.title)}</h1>
<p class="meta">${meta}</p>
<p>${escape(activity.summary)} ${escape(source.about)}</p>
${steps.join("\n")}
</main>
<footer>${escape(source.data)} As they were on ${escape(date)}.</footer>
</body>
</html>`;
}

/** Today, as a report is dated. */
export function reportDate() {
  return new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
}

/** Opens the browser's print dialog on a document, where it can also be saved as a PDF. */
export function printHtml(html: string) {
  const before = document.activeElement;
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
  frame.srcdoc = html;
  frame.addEventListener("load", () => {
    // Printed, the focus goes back to the button: left in this frame, a keyboard would be lost.
    const back = () => before instanceof HTMLElement && before.focus({ preventScroll: true });
    frame.contentWindow?.addEventListener("afterprint", back, { once: true });
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    // print() waits for the dialog in most browsers; where it doesn't, afterprint comes later.
    back();
    // The dialog may still be open, so the frame is left a while before it goes.
    window.setTimeout(() => frame.remove(), 120_000);
  });
  document.body.append(frame);
}
