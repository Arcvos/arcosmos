// The words the apps' pages give search engines: titles, descriptions and headings. Each
// names what a person searching would type ("star size comparison", "stars within 20
// light-years of the Sun") and what the page holds, from its own data where it has it.

/**
 * The words before a panel's title in its H1, with what joins them: a space after a word
 * that leads into the title ("Stellar neighborhood of"), else a colon.
 */
export function headingLead(lead: string) {
  return /\b(of|around|to|near|in|on)$/i.test(lead) ? `${lead} ` : `${lead}: `;
}

/** A count and its noun, singular or plural: "1 planet", "7 planets", "1,204 stars". */
export function counted(n: number, one: string, many = `${one}s`) {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}

/** Names in a sentence: "Sirius", "Sirius and Vega", "Sirius, Canopus and Vega". */
export function listInProse(names: string[]) {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** A portrait's title as a label: "A red dwarf with flares" is "Red dwarf with flares". */
export function withoutArticle(title: string) {
  const rest = title.replace(/^an? /i, "");
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/** A body's name in a sentence: "the Sun", else its name. */
export function inProse(name: string, start = false) {
  if (name !== "Sun") return name;
  return start ? "The Sun" : "the Sun";
}

const UNIT_WORDS: Record<string, [string, string]> = {
  ly: ["light-year", "light-years"],
  pc: ["parsec", "parsecs"],
};

/** A radius as the apps write it, in words: "20 ly" is "20 light-years". */
export function distanceWords(distance: string) {
  const match = /^(\d+(?:\.\d+)?)\s*(ly|pc)$/.exec(distance.trim());
  if (!match) return distance;
  const [one, many] = UNIT_WORDS[match[2]];
  return `${match[1]} ${Number(match[1]) === 1 ? one : many}`;
}

/** What a lookup's title promises, by the kind of object it is. */
export function lookupHead(name: string, type: string | null) {
  switch (type) {
    case "star":
    case "brown_dwarf":
      return {
        title: `${name}: size, distance and temperature`,
        description: `How big, how far and how hot is ${inProse(name)}? Its radius, distance, temperature and spectral type, with every identifier and measurement the catalogs publish, each traced to its source.`,
      };
    case "planet":
      return {
        title: `${name}: size, mass and orbit`,
        description: `How big is ${name}, and how does it orbit its star? Its radius, mass and orbit from the NASA Exoplanet Archive, with every identifier and measurement, each traced to its source.`,
      };
    case "multiple_star":
      return {
        title: `${name}: its stars, distance and catalog data`,
        description: `${name}: its stars, distance and position, with every identifier and measurement the catalogs publish, each traced to its source.`,
      };
    default:
      return {
        title: `${name}: position, type and catalog data`,
        description: `${name}: its position, type, identifiers and measurements from SIMBAD and the other catalogs Arcosmos hosts, each traced to its source.`,
      };
  }
}
