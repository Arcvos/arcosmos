import { ArrowRightIcon } from "lucide-react";
import { inProse } from "#/components/apps/head-text";
import type { ObjectData } from "#/components/apps/lookup/types";
import { ObjectLink } from "#/components/apps/parts";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#/components/ui/table";
import { COMPARISON_IMAGE_LICENSE, type ShareImage } from "#/lib/share-images";
import type { ComparisonArticle } from "./article";

const HEADING =
  "font-display text-[clamp(1.1rem,2vw,1.35rem)] leading-tight font-black text-foreground font-stretch-125% uppercase";
const PROSE = "max-w-[72ch] text-base leading-relaxed text-foreground/90";

/**
 * A comparison's article (article.ts), under the drawing: the answer and its numbers, the
 * larger star in the Sun's place, what each body is, and how each size was measured. It's in
 * the server's HTML, so a search engine reads what the drawing shows. With the pair's own
 * picture (lib/share-images.ts), which an image search can find, where it's up to date.
 *
 * Its root carries the pair's title and sentence, which scripts/build-share-images.mjs reads
 * to draw that picture.
 */
export function ArticleView({
  article,
  objects,
  sentence,
  image,
}: {
  article: ComparisonArticle;
  /** The two bodies, in the order drawn. */
  objects: [ObjectData, ObjectData];
  /** The pair in a sentence: "Antares is about 680 times as wide as the Sun." */
  sentence: string;
  image: ShareImage | null;
}) {
  const names = objects.map((o) => o.canonical_name);
  return (
    <div
      className="flex flex-col gap-10"
      data-share-title={`${names[0]} vs ${names[1]}`}
      data-share-sentence={sentence}
    >
      <section aria-labelledby="answer" className="flex flex-col gap-4">
        <h2 id="answer" className={HEADING}>
          {article.question}
        </h2>
        <p className={PROSE}>{article.answer.join(" ")}</p>
        <div className="max-w-3xl overflow-hidden rounded-xl border border-border/60">
          <Table className="tabular-nums">
            <TableHeader>
              <TableRow>
                <TableHead>
                  <span className="sr-only">Quantity</span>
                </TableHead>
                {names.map((name, i) => (
                  <TableHead key={i} className="text-right">
                    {inProse(name, true)}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {article.table.map((row) => (
                <TableRow key={row.label}>
                  <TableCell className="text-muted-foreground">{row.label}</TableCell>
                  {row.values.map((value, i) => (
                    <TableCell key={i} className="text-right font-mono text-[13px]">
                      {value}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <p className="max-w-[72ch] text-xs text-muted-foreground">
          Radii as their sources give them, or as Arcosmos computes them from published
          measurements, rounded to their uncertainty. Diameters, volumes and ratios are worked out
          from the radii, with their uncertainty carried through.
        </p>
        {image && (
          <figure className="flex max-w-xl flex-col gap-2">
            <img
              src={image.src}
              alt={image.alt}
              width={1200}
              height={630}
              loading="lazy"
              className="h-auto w-full rounded-xl border border-border/60"
            />
            <figcaption className="text-xs leading-relaxed text-muted-foreground">
              {sentence} Drawn to scale from the radii above. Free to reuse under{" "}
              <a
                href={COMPARISON_IMAGE_LICENSE.url}
                rel="license noopener"
                target="_blank"
                className="text-foreground/80 underline underline-offset-2 hover:text-foreground"
              >
                {COMPARISON_IMAGE_LICENSE.name}
              </a>
              : credit Arcosmos and link to this page.
            </figcaption>
          </figure>
        )}
      </section>

      {article.inPlace && (
        <section aria-labelledby="in-place" className="flex flex-col gap-4">
          <h2 id="in-place" className={HEADING}>
            {article.inPlace.question}
          </h2>
          <p className={PROSE}>{article.inPlace.sentences.join(" ")}</p>
        </section>
      )}

      <section aria-labelledby="about" className="flex flex-col gap-4">
        <h2 id="about" className={HEADING}>
          About {inProse(names[0])} and {inProse(names[1])}
        </h2>
        {article.about.map(({ side, sentences }) =>
          sentences.length === 0 ? null : (
            <div key={side} className="flex flex-col gap-1.5">
              <p className={PROSE}>{sentences.join(" ")}</p>
              <ObjectLink
                object={objects[side]}
                className="inline-flex items-center gap-1 self-start text-sm text-nebula-soft"
              >
                Everything known about {inProse(names[side])}
                <ArrowRightIcon className="size-3.5" />
              </ObjectLink>
            </div>
          ),
        )}
      </section>

      <section aria-labelledby="measured" className="flex flex-col gap-4">
        <h2 id="measured" className={HEADING}>
          How these sizes were measured
        </h2>
        {article.sources.map((paragraph, i) => (
          <p key={i} className={PROSE}>
            {paragraph}
          </p>
        ))}
      </section>
    </div>
  );
}
