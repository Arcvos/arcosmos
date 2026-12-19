// Which labs this copy of the site has, by id, without loading them: for the pages that link
// to the labs but shouldn't carry their content (the plain H–R diagram). The
// glob isn't eager, so nothing of a lab is fetched unless something calls its loader, and
// nothing here does. lib/labs.ts says where labs are found. A draft (a lab still being built)
// is among them, since only loading a lab tells, so don't link to one from here.
const found = import.meta.glob("../../private/labs/*/lab.ts");

export const LAB_IDS: string[] = Object.keys(found)
  .map((path) => path.split("/").at(-2) ?? "")
  .sort();
