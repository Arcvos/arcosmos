// What a screen reader is told of a step and of the printed report: the parts of AGENTS.md's
// accessibility rules (Classroom) that can be held without a browser.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";
import type { Activity, Question } from "./engine";
import { LabStepBody, type LabTool } from "./LabStep";
import { reportHtml } from "./report";
import type { useAnswers } from "./useAnswers";

const activityOf = (question: Question<object>): Activity<object, object> =>
  ({
    id: "test",
    title: "A test",
    summary: "It tests.",
    minutes: 1,
    sections: [],
    steps: [
      { id: "one", title: "The first", state: {}, prompt: ["Look."], question, explain: "So." },
    ],
  }) as unknown as Activity<object, object>;

const answers = {
  ready: true,
  outcomes: {},
  record: () => {},
} as unknown as ReturnType<typeof useAnswers>;
const source = {
  lab: "Lab",
  about: "About.",
  data: "Data.",
  stepUrl: (i: number) => `/x?step=${i}`,
};

const render = (question: Question<object>, tools?: Record<string, LabTool>) =>
  renderToStaticMarkup(
    createElement(LabStepBody<object, object>, {
      activity: activityOf(question),
      index: 0,
      situation: {},
      answers,
      tools,
      link: () => ({ to: "/labs" }) as never,
      source,
    }),
  );
const attribute = (html: string, tag: string, name: string) =>
  new RegExp(`<${tag}[^>]* ${name}="([^"]+)"`).exec(html)?.[1];

describe("a step's question", () => {
  it("names its number field, which is described by the unit", () => {
    const html = render({
      kind: "number",
      ask: "How far?",
      unit: "parsecs",
      value: () => 1,
      tolerance: 0.1,
    } as never);
    const [ask, unit] = [
      attribute(html, "input", "aria-labelledby"),
      attribute(html, "input", "aria-describedby"),
    ];
    expect(html).toMatch(new RegExp(`id="${ask}"[^>]*>How far\\?<`));
    expect(html).toMatch(new RegExp(`id="${unit}"[^>]*>parsecs<`));
  });

  it("names its options' group, with one stop for Tab", () => {
    const html = render({
      kind: "choice",
      ask: "Which?",
      options: ["A", "B", "C"],
      answer: 1,
    } as never);
    expect(html).toMatch(
      new RegExp(`id="${attribute(html, "div", "aria-labelledby")}"[^>]*>Which\\?<`),
    );
    expect(html.match(/role="radio"/g)).toHaveLength(3);
    expect(html.match(/tabindex="0"/gi)).toHaveLength(1);
  });

  it("offers a task's tool as a button that says whether it's on", () => {
    const tool = {
      label: "Draw a box",
      activeLabel: "Drawing a box…",
      icon: () => null,
      onToggle: () => {},
    };
    const task = {
      kind: "task",
      ask: "Draw one.",
      tool: "box",
      button: "Check",
      check: () => ({}),
    } as never;
    expect(render(task, { box: { ...tool, active: false } as never })).toMatch(
      /<button[^>]*aria-pressed="false"[^>]*>Draw a box</,
    );
    expect(render(task, { box: { ...tool, active: true } as never })).toMatch(
      /<button[^>]*aria-pressed="true"[^>]*>Drawing a box…</,
    );
  });
});

describe("the printed report", () => {
  it("has a language, a title, and headings that never skip a level", () => {
    const html = reportHtml({
      activity: activityOf({ kind: "choice", ask: "Which?", options: ["A"], answer: 0 } as never),
      source,
      outcomes: {
        one: { verdict: "correct", answer: "A", feedback: "Yes.", attempts: 1 } as never,
      },
      date: "today",
    });
    expect(html).toContain('<html lang="en">');
    expect(html).toMatch(/<title>A test/);
    const levels = [...html.matchAll(/<h(\d)/g)].map((m) => Number(m[1]));
    expect(levels[0]).toBe(1);
    levels.slice(1).forEach((level, i) => expect(level - levels[i]).toBeLessThanOrEqual(1));
  });
});
