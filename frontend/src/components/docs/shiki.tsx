// Code colored as VS Code colors it: Shiki, which runs VS Code's own TextMate grammars, with
// its default dark theme (Dark+). Only the four languages the docs show are loaded, and the
// regex engine is Shiki's JavaScript one, so it needs no WebAssembly and runs the same in the
// Worker and the browser. About 80 KB gzipped, so pages load it lazily through highlight.tsx.
import { Fragment, useMemo } from "react";
import { createHighlighterCoreSync, type HighlighterCore, type ThemedToken } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import json from "shiki/langs/json.mjs";
import python from "shiki/langs/python.mjs";
import shellscript from "shiki/langs/shellscript.mjs";
import typescript from "shiki/langs/typescript.mjs";
import darkPlus from "shiki/themes/dark-plus.mjs";
import type { Lang } from "./highlight";

const GRAMMAR: Record<Lang, string> = {
  bash: "shellscript",
  ts: "typescript",
  python: "python",
  json: "json",
};

const THEME = "dark-plus";

// Made on first use: compiling a grammar's rules is the costly part.
let highlighter: HighlighterCore | null = null;

function shiki(): HighlighterCore {
  highlighter ??= createHighlighterCoreSync({
    themes: [darkPlus],
    langs: [shellscript, typescript, python, json],
    engine: createJavaScriptRegexEngine(),
  });
  return highlighter;
}

// Shiki's font styles, as bits.
const ITALIC = 1;
const BOLD = 2;

/** A text's tokens, line by line, each with its color. */
export function tokensOf(code: string, lang: Lang): ThemedToken[][] {
  return shiki().codeToTokensBase(code, { lang: GRAMMAR[lang], theme: THEME });
}

/** A text's colored spans, lines joined by newlines, so it copies and selects as written. */
export function Tokens({ code, lang }: { code: string; lang: Lang }) {
  const lines = useMemo(() => tokensOf(code, lang), [code, lang]);
  return (
    <>
      {lines.map((line, i) => (
        <Fragment key={i}>
          {i > 0 && "\n"}
          {line.map((token, j) => (
            <span
              key={j}
              style={{
                color: token.color,
                fontStyle: token.fontStyle && token.fontStyle & ITALIC ? "italic" : undefined,
                fontWeight: token.fontStyle && token.fontStyle & BOLD ? 600 : undefined,
              }}
            >
              {token.content}
            </span>
          ))}
        </Fragment>
      ))}
    </>
  );
}
