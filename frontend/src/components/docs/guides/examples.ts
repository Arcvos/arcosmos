// The guides' examples: each request as curl sends it, and the same in the TypeScript and
// Python SDKs. Kept apart from the pages so a script can run every one against the API: the
// snippets assume a client named `astro` (and the SDK's helpers imported), as Getting started
// makes one, and print what their comments say they print.

/** The public API's address, as the guides show it. */
export const PUBLIC_API = "https://api.arcosmos.space/api/v1";

export interface GuideRequest {
  method?: "GET" | "POST";
  /** The path under /api/v1, unencoded: `/objects/Proxima Centauri`. */
  path: string;
  /** Query parameters, unencoded: `{ radius: "10 ly" }`. */
  query?: Record<string, string>;
  /** A POST's JSON body. */
  body?: unknown;
}

export interface GuideExample {
  request: GuideRequest;
  ts: string;
  python: string;
}

/**
 * The request as curl, with the reader's key in `$ARCOSMOS_API_KEY`, one option a line. A body
 * makes it a POST, as curl sends `-d`.
 */
export function curlOf({ path, query, body }: GuideRequest): string {
  const url = PUBLIC_API + path.split("/").map(encodeURIComponent).join("/");
  const lines = [
    `curl ${query ? "-G " : ""}'${url}'`,
    `-H "Authorization: Bearer $ARCOSMOS_API_KEY"`,
  ];
  for (const [name, value] of Object.entries(query ?? {})) {
    lines.push(`--data-urlencode '${name}=${value}'`);
  }
  if (body !== undefined) {
    lines.push(`-H "Content-Type: application/json"`, `-d '${JSON.stringify(body)}'`);
  }
  return lines.join(" \\\n  ");
}

const BATCH = ["Sirius", "HD 209458", "Gaia DR3 4057481992816393600", "Betelguese", "tau CMa"];

const MATCH_POSITIONS = [
  { ra: 269.448502525, dec: 4.739420051, epoch: 2016 },
  { ra: 10, dec: 10 },
];

export const EXAMPLES = {
  // --- Getting started -------------------------------------------------------------------
  first: {
    request: { path: "/objects/Betelgeuse" },
    ts: `const { data: star, metadata } = await astro.objects.get("Betelgeuse");
console.log(star.canonical_name, star.object_type); // Betelgeuse star

const parallax = star.measurements.find((m) => m.quantity === "parallax")!;
console.log(parallax.value, parallax.unit, parallax.uncertainty); // 6.55 mas { kind: 'symmetric', value: 0.83 }
console.log(metadata.catalogs.map((c) => c.id)); // [ 'hipparcos', 'jmdc', 'jsdc', 'literature', 'simbad' ]`,
    python: `answer = astro.objects.get("Betelgeuse")
star = answer["data"]
print(star["canonical_name"], star["object_type"])  # Betelgeuse star

parallax = next(m for m in star["measurements"] if m["quantity"] == "parallax")
print(parallax["value"], parallax["unit"], parallax["uncertainty"])  # 6.55 mas {'kind': 'symmetric', 'value': 0.83}
print([c["id"] for c in answer["metadata"]["catalogs"]])  # ['hipparcos', 'jmdc', 'jsdc', 'literature', 'simbad']`,
  },
  pages: {
    request: { path: "/stars", query: { distance_max: "10 pc", sort: "distance", limit: "50" } },
    ts: `const first = await astro.stars.search({ distance_max: "10 pc", sort: "distance", limit: 50 });
console.log(first.data.length, first.metadata.page.total); // 50 387

let count = 0;
for await (const star of astro.stars.search({ distance_max: "10 pc", limit: 50 })) count++;
console.log(count); // 387: every star within 10 pc, page after page`,
    python: `first = astro.stars.search(distance_max="10 pc", sort="distance", limit=50)
print(len(first.data), first.total)  # 50 387

count = sum(1 for star in astro.stars.search(distance_max="10 pc", limit=50))
print(count)  # 387: every star within 10 pc, page after page`,
  },
  errors: {
    request: { path: "/objects/Betelguese" },
    ts: `try {
  await astro.objects.get("Betelguese");
} catch (e) {
  if (e instanceof ArcosmosError && e.is("not_found")) {
    console.log(e.status, e.message); // 404 No object is known by "Betelguese".
    console.log(e.details?.suggestions?.map((s) => s.name)); // [ 'Betelgeuse' ]
  }
}`,
    python: `from arcosmos import NotFoundError

try:
    astro.objects.get("Betelguese")
except NotFoundError as e:
    print(e.status, e.message)  # 404 No object is known by "Betelguese".
    print([s["name"] for s in e.details["suggestions"]] if e.details else [])  # ['Betelgeuse']`,
  },

  // --- Resolving names -------------------------------------------------------------------
  names: {
    request: { path: "/objects/alpha Orionis" },
    ts: `for (const name of ["Betelgeuse", "alpha Orionis", "alf Ori", "HIP 27989", "HD 39801"]) {
  const { data } = await astro.objects.get(name);
  console.log(name, "→", data.canonical_name, data.id);
}
// Each line: → Betelgeuse ef957432-56ce-418c-b315-f03357c83dac`,
    python: `for name in ["Betelgeuse", "alpha Orionis", "alf Ori", "HIP 27989", "HD 39801"]:
    data = astro.objects.get(name)["data"]
    print(name, "→", data["canonical_name"], data["id"])
# Each line: → Betelgeuse ef957432-56ce-418c-b315-f03357c83dac`,
  },
  ambiguous: {
    request: { path: "/objects/tau CMa" },
    ts: `try {
  await astro.objects.get("tau CMa");
} catch (e) {
  if (e instanceof ArcosmosError && e.is("ambiguous_identifier")) {
    for (const c of e.details.candidates) console.log(c.canonical_name, c.object_type, c.id);
    // tau CMa star 5f702ed8-…
    // Tau CMa star_cluster ed53b224-…
  }
}`,
    python: `from arcosmos import AmbiguousIdentifierError

try:
    astro.objects.get("tau CMa")
except AmbiguousIdentifierError as e:
    for c in e.details["candidates"]:
        print(c["canonical_name"], c["object_type"], c["id"])
    # tau CMa star 5f702ed8-…
    # Tau CMa star_cluster ed53b224-…`,
  },
  batch: {
    request: { method: "POST", path: "/objects/resolve", body: { identifiers: BATCH } },
    ts: `const { data } = await astro.objects.resolve({
  identifiers: ["Sirius", "HD 209458", "Gaia DR3 4057481992816393600", "Betelguese", "tau CMa"],
});
for (const entry of data) console.log(entry.query, entry.status);
// Sirius resolved, HD 209458 resolved, Gaia DR3 4057481992816393600 resolved,
// Betelguese not_found, tau CMa ambiguous`,
    python: `data = astro.objects.resolve(
    identifiers=["Sirius", "HD 209458", "Gaia DR3 4057481992816393600", "Betelguese", "tau CMa"],
)["data"]
for entry in data:
    print(entry["query"], entry["status"])
# Sirius resolved, HD 209458 resolved, Gaia DR3 4057481992816393600 resolved,
# Betelguese not_found, tau CMa ambiguous`,
  },
  complete: {
    request: { path: "/names", query: { q: "Proxima", limit: "3" } },
    ts: `const { data } = await astro.names.complete({ q: "Proxima", limit: 3 });
for (const c of data) console.log(c.name, "→", c.query);
// Proxima → Proxima, Proxima b → Proxima b, Proxima c → Proxima c`,
    python: `data = astro.names.complete(q="Proxima", limit=3)["data"]
for c in data:
    print(c["name"], "→", c["query"])
# Proxima → Proxima, Proxima b → Proxima b, Proxima c → Proxima c`,
  },

  // --- Exoplanets ------------------------------------------------------------------------
  exoplanets: {
    request: {
      path: "/exoplanets",
      query: { distance_max: "50 ly", radius_max: "1.5 R_earth", sort: "distance", limit: "5" },
    },
    ts: `const page = await astro.exoplanets.search({
  distance_max: "50 ly",
  radius_max: "1.5 R_earth",
  sort: "distance",
  limit: 5,
});
console.log(page.metadata.page.total); // how many there are, about 66
for (const planet of page.data) console.log(planet.name, planet.host?.name);
// Proxima Cen b Proxima Cen, Proxima Cen d Proxima Cen, Barnard b Barnard's star, …`,
    python: `page = astro.exoplanets.search(
    distance_max="50 ly",
    radius_max="1.5 R_earth",
    sort="distance",
    limit=5,
)
print(page.total)  # how many there are, about 66
for planet in page.data:
    print(planet["name"], planet["host"] and planet["host"]["name"])
# Proxima Cen b Proxima Cen, Proxima Cen d Proxima Cen, Barnard b Barnard's star, …`,
  },
  nearbyExoplanets: {
    request: {
      path: "/exoplanets",
      query: { host_distance_max: "10 ly", sort: "host_distance" },
    },
    ts: `const page = await astro.exoplanets.search({
  host_distance_max: "10 ly",
  sort: "host_distance",
});
for (const { name, host_distance, system_distance } of page.data) {
  console.log(name, host_distance?.value, system_distance?.value); // both in pc
}
// Proxima Cen b 1.3019705975979945 1.30119, …, GJ 411 b 2.546130149516401 5.675773, …`,
    python: `page = astro.exoplanets.search(host_distance_max="10 ly", sort="host_distance")
for planet in page.data:
    derived, archive = planet["host_distance"], planet["system_distance"]
    print(planet["name"], derived and derived["value"], archive and archive["value"])  # both in pc
# Proxima Cen b 1.3019705975979945 1.30119, …, GJ 411 b 2.546130149516401 5.675773, …`,
  },
  temperate: {
    request: {
      path: "/exoplanets",
      query: {
        insolation_flux_min: "0.25 S_earth",
        insolation_flux_max: "2 S_earth",
        radius_max: "1.6 R_earth",
        calculated: "exclude",
        sort: "insolation_flux",
      },
    },
    ts: `for await (const planet of astro.exoplanets.search({
  insolation_flux_min: "0.25 S_earth",
  insolation_flux_max: "2 S_earth",
  radius_max: "1.6 R_earth",
  calculated: "exclude",
  sort: "insolation_flux",
})) {
  console.log(planet.name);
}`,
    python: `for planet in astro.exoplanets.search(
    insolation_flux_min="0.25 S_earth",
    insolation_flux_max="2 S_earth",
    radius_max="1.6 R_earth",
    calculated="exclude",
    sort="insolation_flux",
):
    print(planet["name"])`,
  },
  planets: {
    request: { path: "/objects/TRAPPIST-1/planets" },
    ts: `const { data } = await astro.objects.planets("TRAPPIST-1");
console.log(data.map((p) => p.canonical_name)); // the seven, TRAPPIST-1 b to h`,
    python: `data = astro.objects.planets("TRAPPIST-1")["data"]
print([p["canonical_name"] for p in data])  # the seven, TRAPPIST-1 b to h`,
  },
  solutions: {
    request: { path: "/objects/TRAPPIST-1 e/solutions" },
    ts: `const { data } = await astro.objects.solutions("TRAPPIST-1 e");
for (const s of data) console.log(s.reference?.label, s.default ? "(the archive's default)" : "");`,
    python: `data = astro.objects.solutions("TRAPPIST-1 e")["data"]
for s in data:
    print(s["reference"] and s["reference"]["label"], "(the archive's default)" if s["default"] else "")`,
  },
  system: {
    request: { path: "/objects/TRAPPIST-1/system" },
    ts: `const { data } = await astro.objects.system("TRAPPIST-1");
for (const star of data.stars) {
  console.log(star.object.canonical_name, star.planets.length); // TRAPPIST-1 7
}`,
    python: `data = astro.objects.system("TRAPPIST-1")["data"]
for star in data["stars"]:
    print(star["object"]["canonical_name"], len(star["planets"]))  # TRAPPIST-1 7`,
  },

  // --- Nearby stars ----------------------------------------------------------------------
  nearby: {
    request: { path: "/objects/Sun/nearby", query: { radius: "10 ly" } },
    ts: `for await (const star of astro.objects.nearby("Sun", { radius: "10 ly" })) {
  console.log(star.object?.canonical_name, quantity(star.distance, "length").to("ly").toString());
}
// Proxima Centauri 4.246459923404927 ± 0.00031072345382915606 ly
// Rigil Kentaurus 4.321039450612533 ± 0.02352840078888713 ly, …`,
    python: `for star in astro.objects.nearby("Sun", radius="10 ly"):
    print(star["object"] and star["object"]["canonical_name"], quantity(star["distance"]).to("ly"))
# Proxima Centauri 4.246459923404927 ± 0.00031072345382915606 lyr
# Rigil Kentaurus 4.321039450612533 ± 0.02352840078888713 lyr, …`,
  },
  nearbyHosts: {
    request: { path: "/objects/Sun/nearby", query: { radius: "20 ly", has_planets: "true" } },
    ts: `for await (const star of astro.objects.nearby("Sun", { radius: "20 ly", has_planets: true })) {
  console.log(star.object?.canonical_name, star.planet_count);
}
// Proxima Centauri 2, Barnard's star 4, Lalande 21185 2, …`,
    python: `for star in astro.objects.nearby("Sun", radius="20 ly", has_planets=True):
    print(star["object"] and star["object"]["canonical_name"], star["planet_count"])
# Proxima Centauri 2, Barnard's star 4, Lalande 21185 2, …`,
  },
  skyNearby: {
    request: {
      path: "/sky/nearby",
      query: { ra: "101.287", dec: "-16.716", distance: "2.64 pc", radius: "2 pc" },
    },
    ts: `const { data } = await astro.sky.nearby({ ra: 101.287, dec: -16.716, distance: "2.64 pc", radius: "2 pc" });
for (const star of data) console.log(star.object?.canonical_name, star.distance.value);
// Sirius 0.003, Sirius B 0.03, … (pc from the point)`,
    python: `data = astro.sky.nearby(ra=101.287, dec=-16.716, distance="2.64 pc", radius="2 pc").data
for star in data:
    print(star["object"] and star["object"]["canonical_name"], star["distance"]["value"])
# Sirius 0.003, Sirius B 0.03, … (pc from the point)`,
  },
  distance: {
    request: { path: "/objects/Proxima Centauri/distance/Sirius" },
    ts: `const { data } = await astro.objects.distance("Proxima Centauri", "Sirius");
console.log(quantity(data.distance, "length").to("ly").toString()); // 9.352836842249124 ± 0.03194589063656695 ly`,
    python: `data = astro.objects.distance("Proxima Centauri", "Sirius")["data"]
print(quantity(data["distance"]).to("ly"))  # 9.352836842249124 ± 0.03194589063656695 lyr`,
  },
  whiteDwarfs: {
    request: {
      path: "/stars",
      query: { distance_max: "10 pc", absolute_g_mag_min: "10 mag", bp_rp_max: "0.8 mag" },
    },
    ts: `for await (const star of astro.stars.search({
  distance_max: "10 pc",
  absolute_g_mag_min: "10 mag",
  bp_rp_max: "0.8 mag",
})) {
  console.log(star.object?.canonical_name, star.photometry.absolute_g_mag?.value);
}
// Sirius B 11.39145351662943, van Maanen's Star 14.124832579641176, …`,
    python: `for star in astro.stars.search(
    distance_max="10 pc",
    absolute_g_mag_min="10 mag",
    bp_rp_max="0.8 mag",
):
    absolute_g = star["photometry"]["absolute_g_mag"]
    print(star["object"] and star["object"]["canonical_name"], absolute_g and absolute_g["value"])
# Sirius B 11.39145351662943, van Maanen's Star 14.124832579641176, …`,
  },

  // --- Cone search and cross-match -------------------------------------------------------
  cone: {
    request: { path: "/sky/cone", query: { ra: "83.8221", dec: "-5.3911", radius: "30 arcsec" } },
    ts: `const page = await astro.sky.cone({ ra: 83.8221, dec: -5.3911, radius: "30 arcsec" });
console.log(page.metadata.page.total); // about 250 objects in the Trapezium's core
for (const hit of page.data) console.log(hit.object.canonical_name, hit.separation.value);`,
    python: `page = astro.sky.cone(ra=83.8221, dec=-5.3911, radius="30 arcsec")
print(page.total)  # about 250 objects in the Trapezium's core
for hit in page.data:
    print(hit["object"]["canonical_name"], hit["separation"]["value"])`,
  },
  objectCone: {
    request: { path: "/objects/M 13/cone", query: { radius: "1 arcmin" } },
    ts: `const page = await astro.objects.cone("M 13", { radius: "1 arcmin" });
console.log(page.metadata.page.total); // about 400 objects around the cluster's center`,
    python: `page = astro.objects.cone("M 13", radius="1 arcmin")
print(page.total)  # about 400 objects around the cluster's center`,
  },
  match: {
    request: {
      method: "POST",
      path: "/sky/match",
      body: { positions: MATCH_POSITIONS, radius: "5 arcsec", limit: 5 },
    },
    ts: `const { data } = await astro.sky.match({
  positions: [
    { ra: 269.448502525, dec: 4.739420051, epoch: 2016 }, // Barnard's star, as Gaia saw it
    { ra: 10, dec: 10 },
  ],
  radius: "5 arcsec",
  limit: 5,
});
for (const entry of data) {
  if (entry.status === "matched") console.log(entry.matches.map((m) => m.object.canonical_name));
  else console.log(entry.status);
}
// [ "Barnard's Star b", "Barnard's Star c", "Barnard's Star d", "Barnard's Star e", "Barnard's star" ]
// unmatched`,
    python: `data = astro.sky.match(
    positions=[
        {"ra": 269.448502525, "dec": 4.739420051, "epoch": 2016},  # Barnard's star, as Gaia saw it
        {"ra": 10, "dec": 10},
    ],
    radius="5 arcsec",
    limit=5,
)["data"]
for entry in data:
    if entry["status"] == "matched":
        print([m["object"]["canonical_name"] for m in entry["matches"]])
    else:
        print(entry["status"])
# ["Barnard's Star b", "Barnard's Star c", "Barnard's Star d", "Barnard's Star e", "Barnard's star"]
# unmatched`,
  },

  // --- Gaia ------------------------------------------------------------------------------
  gaiaSource: {
    request: { path: "/objects/Gaia DR3 4057481992816393600" },
    ts: `const { data, metadata } = await astro.objects.get("Gaia DR3 4057481992816393600");
console.log(data.canonical_name, data.object_type); // Gaia DR4 4057481992816393600 star
console.log(data.id, metadata.catalogs.map((c) => c.id)); // 67616961-0004-8000-… [ 'gaia-dr3', 'gaia-dr4' ]`,
    python: `answer = astro.objects.get("Gaia DR3 4057481992816393600")
print(answer["data"]["canonical_name"], answer["data"]["object_type"])  # Gaia DR4 4057481992816393600 star
print(answer["data"]["id"], [c["id"] for c in answer["metadata"]["catalogs"]])  # 67616961-0004-8000-… ['gaia-dr3', 'gaia-dr4']`,
  },
  gaiaRecord: {
    request: { path: "/catalogs/gaia-dr4/records/4057481992816393600" },
    ts: `const { data } = await astro.catalogs.record("gaia-dr4", "4057481992816393600");
const ruwe = data.columns.find((c) => c.name === "ruwe")!;
console.log(data.columns.length, ruwe.value, ruwe.description); // 98 columns, Gaia's own names`,
    python: `data = astro.catalogs.record("gaia-dr4", "4057481992816393600")["data"]
ruwe = next(c for c in data["columns"] if c["name"] == "ruwe")
print(len(data["columns"]), ruwe["value"], ruwe["description"])  # 98 columns, Gaia's own names`,
  },
  gaiaCone: {
    request: {
      path: "/catalogs/gaia-dr3/cone",
      query: { ra: "217.4293", dec: "-62.6795", radius: "2 arcmin", g_mag_max: "15 mag" },
    },
    ts: `for await (const row of astro.catalogs.cone("gaia-dr3", {
  ra: 217.4293,
  dec: -62.6795,
  radius: "2 arcmin",
  g_mag_max: "15 mag",
})) {
  console.log(row.object.canonical_name, row.values.phot_g_mean_mag, row.separation.value);
}
// Gaia DR3 5853495552084842240 14.273758 107.7485613891646, …, Proxima Centauri 8.984749 62.33407411172819, …`,
    python: `for row in astro.catalogs.cone("gaia-dr3", ra=217.4293, dec=-62.6795, radius="2 arcmin", g_mag_max="15 mag"):
    print(row["object"]["canonical_name"], row["values"]["phot_g_mean_mag"], row["separation"]["value"])
# Gaia DR3 5853495552084842240 14.273758 107.7485613891646, …, Proxima Centauri 8.984749 62.33407411172819, …`,
  },

  // --- Measurements ----------------------------------------------------------------------
  quantity: {
    request: { path: "/objects/Proxima Centauri" },
    ts: `const { data } = await astro.objects.get("Proxima Centauri");
const parallax = data.measurements.find((m) => m.quantity === "parallax")!;
console.log(quantity(parallax, "angle").to("arcsec").toString()); // 0.7680665391873573 ± 0.000056201234000000006 arcsec`,
    python: `data = astro.objects.get("Proxima Centauri")["data"]
parallax = next(m for m in data["measurements"] if m["quantity"] == "parallax")
print(quantity(parallax).to("arcsec"))  # 0.7680665391873573 ± 5.6201234000000006e-05 arcsec`,
  },
  derived: {
    request: { path: "/objects/Betelgeuse" },
    ts: `const { data } = await astro.objects.get("Betelgeuse");
const radius = data.derived.find((d) => d.quantity === "radius")!;
console.log(radius.value, radius.unit, radius.method); // 787.64… R_sun angular_diameter_and_parallax
for (const input of radius.inputs) console.log(input.quantity, input.value, input.source.catalog);
// angular_diameter_limb_darkened 42.49 literature
// parallax 5.8 literature`,
    python: `data = astro.objects.get("Betelgeuse")["data"]
radius = next(d for d in data["derived"] if d["quantity"] == "radius")
print(radius["value"], radius["unit"], radius["method"])  # 787.64… R_sun angular_diameter_and_parallax
for i in radius["inputs"]:
    print(i["quantity"], i["value"], i["source"]["catalog"])
# angular_diameter_limb_darkened 42.49 literature
# parallax 5.8 literature`,
  },
} satisfies Record<string, GuideExample>;

export type ExampleName = keyof typeof EXAMPLES;
