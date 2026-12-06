// Code in the docs, colored as VS Code's Dark+ theme colors it (shiki.tsx). The highlighter is
// about 80 KB gzipped, so the browser loads it lazily, behind a Suspense boundary:
// - the server uses it directly, so the HTML it sends is already colored;
// - in the browser, React keeps that HTML as it is until the chunk arrives, then hydrates it,
//   so the rest of the page doesn't wait for the highlighter;
// - on a page reached by a link, the code shows plain for the moment the chunk takes.
import { createIsomorphicFn } from "@tanstack/react-start";
import { Suspense, lazy } from "react";
import { Tokens as ServerTokens } from "./shiki";

/** The languages the docs show code in. */
export type Lang = "bash" | "ts" | "python" | "json";

/** Dark+'s plain text color, for the parts of the code no token colors. */
export const CODE_TEXT = "text-[#d4d4d4]";

// The compiler keeps only the client's branch in the browser's build, so the static import
// above goes with the server's and shiki.tsx stays a chunk of its own there.
const Tokens = createIsomorphicFn()
  .server(() => ServerTokens)
  .client(() => lazy(() => import("./shiki").then((m) => ({ default: m.Tokens }))))();

/** A text's colored spans, to go inside a `<code>`. */
export function Highlighted({ code, lang }: { code: string; lang: Lang }) {
  return (
    <Suspense fallback={code}>
      <Tokens code={code} lang={lang} />
    </Suspense>
  );
}
