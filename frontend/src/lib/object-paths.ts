// Where an object's page is: /stars/betelgeuse, /planets/trappist-1-e, /objects/m-31.
//
// The section follows the object's canonical type, and the last part is its canonical name as
// a slug. A slug is read back as a query by turning its hyphens into spaces, which
// resolution reads as the name ("trappist 1 e" is TRAPPIST-1 e). That loses what a hyphen or
// a plus meant in a designation (BD+20 2457, 2MASS J1647-4550), and a name can lead to a
// namesake (Fomalhaut b, the planet, resolves to the star Fomalhaut B). So a name's slug is
// used only once resolving it has given the object back (`verifiedPath` in server/objects.ts);
// otherwise the page is at the object's id, /planets/<id>.

export type ObjectSection = "stars" | "planets" | "objects";

/** A page's place: its section, and the object's slug or id. */
export interface ObjectPath {
  section: ObjectSection;
  key: string;
}

/** The canonical types whose pages are under /stars/. */
const STELLAR = new Set(["star", "brown_dwarf", "multiple_star"]);

/** The section an object's page is in, by its canonical type. */
export function sectionOf(type: string | null | undefined): ObjectSection {
  if (type && STELLAR.has(type)) return "stars";
  if (type === "planet") return "planets";
  return "objects";
}

const OBJECT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Whether a page's key is an object id rather than a name's slug. */
export function isObjectId(key: string): boolean {
  return OBJECT_ID.test(key);
}

/**
 * A name as it appears in a page's address: lower case, accents and apostrophes dropped, a
 * decimal point kept (GJ 639.1 A, gj-639.1-a), and every other run of anything but a letter
 * or digit a single hyphen. Empty for a name with no Latin letter or digit.
 */
export function slugOf(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/(?<![0-9])\.|\.(?![0-9])/g, "-")
    .replace(/[^a-z0-9.]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** What a page's key asks the API for: an id as it is, a slug with its hyphens as spaces. */
export function queryOfKey(key: string): string {
  return isObjectId(key) ? key : key.replace(/-/g, " ").trim();
}

/** A page's path on the site. */
export function pathOf({ section, key }: ObjectPath): string {
  return `/${section}/${key}`;
}

/**
 * The page to link to for an object when its name's slug hasn't been checked: its id, in its
 * type's section. The page itself moves the reader on to the name, where the name leads back.
 */
export function idPath(object: { id: string; object_type?: string | null }): ObjectPath {
  return { section: sectionOf(object.object_type), key: object.id };
}
