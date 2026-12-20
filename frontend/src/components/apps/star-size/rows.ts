// The star size instrument's stars, the rows they're shown in, and what a row can show of them.
// A lab's step names a row and what it shows by these ids (lab.ts).

/** Every star the instrument has, by the name the API resolves, in the order drawn. */
export const STARS = ["Arcturus", "Aldebaran", "Sirius", "Rigel", "Betelgeuse"] as const;

export type StarName = (typeof STARS)[number];

/** A row of stars, and whether it's ever moved to one distance: its scale has room for both. */
export interface Row {
  stars: StarName[];
  moves: boolean;
}

/**
 * The rows. Arcturus and Aldebaran look equally wide, and one is nearly twice the other. Sirius
 * and Rigel go further: Sirius looks more than twice as wide, and Rigel is about 44 times as
 * wide. Betelgeuse stands alone: from 100 light-years it would look ten times as wide as any of
 * them, so it's only shown as from Earth.
 */
export const ROWS = {
  four: { stars: ["Arcturus", "Aldebaran", "Sirius", "Rigel"], moves: true },
  alike: { stars: ["Arcturus", "Aldebaran"], moves: true },
  opposite: { stars: ["Sirius", "Rigel"], moves: true },
  betelgeuse: { stars: ["Betelgeuse"], moves: false },
} satisfies Record<string, Row>;

export type RowId = keyof typeof ROWS;

/**
 * What a row shows of its stars:
 * - `widths`: each as wide as it looks from Earth;
 * - `distances`: and how far each is;
 * - `same`: all of them at one distance;
 * - `sizes`: and how many Suns wide each is;
 * - `errors`: as from Earth, each value with its uncertainty;
 * - `range`: and how wide the star is, with the widths its uncertainty allows drawn around it.
 */
export const SHOWS = ["widths", "distances", "same", "sizes", "errors", "range"] as const;

export type Show = (typeof SHOWS)[number];

/** Whether the stars are at one distance, not their own. */
export const isMoved = (show: Show) => show === "same" || show === "sizes";

/** Whether each value comes with its uncertainty. */
export const hasErrors = (show: Show) => show === "errors" || show === "range";

/**
 * The distance every star is moved to, in light-years. From there the first four look about as
 * wide as they do from Earth, the widest 22 milliarcseconds against 21, so one scale draws both.
 */
export const SAME_DISTANCE = 100;
