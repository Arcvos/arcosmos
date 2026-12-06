// A description from the API's OpenAPI document, as the reference lays it out. The API writes
// a long description as a lead paragraph, then paragraphs that each open with a bold title
// ending in a full stop ("**Units.** A distance is…"). The reference shows the lead and
// folds each titled part under its title, so a route reads at a glance and every detail is
// still a click away (and in the page's HTML).

export type Topic = { title: string; text: string };

export type Outline = {
  /** The first paragraph, unless the text opens with a titled part. */
  lead: string;
  /** Untitled paragraphs between the lead and the first titled part, as markdown. */
  more: string;
  /** The titled parts in order, each running until the next. */
  topics: Topic[];
};

/** A bold title closing with a full stop (or ? or !) that opens a paragraph. */
const TITLE = /^\*\*([^*]+?)[.?!]\*\*\s*/;

export function outline(text: string): Outline {
  const runs = text
    .trim()
    .split(/\n\s*\n/)
    .filter((run) => run.trim() !== "");
  const untitled: string[] = [];
  const topics: Topic[] = [];
  for (const run of runs) {
    const title = TITLE.exec(run);
    if (title) {
      topics.push({ title: title[1].trim(), text: run.slice(title[0].length) });
    } else if (topics.length > 0) {
      topics[topics.length - 1].text += `\n\n${run}`;
    } else {
      untitled.push(run);
    }
  }
  return { lead: untitled[0] ?? "", more: untitled.slice(1).join("\n\n"), topics };
}

/** A heading's anchor: "API keys" is `api-keys`. */
export function slugOf(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
