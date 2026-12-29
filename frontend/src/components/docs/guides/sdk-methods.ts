// Every method of the two SDKs, for the method reference on each SDK's guide. Both mirror the
// API's routes the same way, so one table serves both, with each call spelled as its language
// writes it. sdk-methods.test.ts holds it to the SDKs: every operation they have a method for,
// with its route and its query parameters, and the method's name in each.

export interface SdkMethod {
  /** The operation it sends, by the API's operationId, which is its route's anchor in the reference. */
  operation: string;
  /** Its route, as `GET /objects/{identifier}`. */
  route: string;
  /** The call in TypeScript, after `astro.`, with what it needs. */
  ts: string;
  /** The call in Python, after `astro.`, with what it needs. */
  python: string;
  /** The query or body parameters it may also take, in the API's names. */
  optional?: string[];
  /** What it does, in a line. */
  summary: string;
  /** It returns a list in pages. */
  paged?: true;
  /** What it returns where that isn't the API's JSON, in each language. */
  returns?: { ts: string; python: string };
}

export interface SdkGroup {
  /** The group's property on the client, in each language. */
  ts: string;
  python: string;
  /** What its methods reach. */
  summary: string;
  methods: SdkMethod[];
}

const PAGE = ["limit", "cursor"];

export const SDK_GROUPS: SdkGroup[] = [
  {
    ts: "objects",
    python: "objects",
    summary:
      "Objects by name, designation or id, and what relates to them. Each takes the identifier first.",
    methods: [
      {
        operation: "getObject",
        route: "GET /objects/{identifier}",
        ts: "objects.get(identifier)",
        python: "objects.get(identifier)",
        summary: "An object with its identifiers, relations and every catalog's measurements.",
      },
      {
        operation: "listPlanets",
        route: "GET /objects/{identifier}/planets",
        ts: "objects.planets(identifier)",
        python: "objects.planets(identifier)",
        summary: "The planets an object hosts.",
      },
      {
        operation: "listNearbyStars",
        route: "GET /objects/{identifier}/nearby",
        ts: "objects.nearby(identifier, { radius })",
        python: "objects.nearby(identifier, radius=...)",
        optional: ["has_planets", ...PAGE],
        summary: "Stars within a distance in space of an object, nearest first.",
        paged: true,
      },
      {
        operation: "getDistance",
        route: "GET /objects/{identifier}/distance/{other}",
        ts: "objects.distance(identifier, other)",
        python: "objects.distance(identifier, other)",
        summary: "The distance in space between two stars.",
      },
      {
        operation: "resolveIdentifiers",
        route: "POST /objects/resolve",
        ts: "objects.resolve({ identifiers })",
        python: "objects.resolve(identifiers=...)",
        summary: "Up to 100 identifiers at once, each with its own status.",
      },
      {
        operation: "listMembers",
        route: "GET /objects/{identifier}/members",
        ts: "objects.members(identifier)",
        python: "objects.members(identifier)",
        optional: PAGE,
        summary: "The objects filed under an object in SIMBAD's hierarchy.",
        paged: true,
      },
      {
        operation: "listParents",
        route: "GET /objects/{identifier}/parents",
        ts: "objects.parents(identifier)",
        python: "objects.parents(identifier)",
        optional: PAGE,
        summary: "The objects an object is filed under in SIMBAD's hierarchy.",
        paged: true,
      },
      {
        operation: "listSolutions",
        route: "GET /objects/{identifier}/solutions",
        ts: "objects.solutions(identifier)",
        python: "objects.solutions(identifier)",
        summary: "Every published parameter set for a planet or its host star.",
      },
      {
        operation: "getSystem",
        route: "GET /objects/{identifier}/system",
        ts: "objects.system(identifier)",
        python: "objects.system(identifier)",
        summary: "A star's whole system: its stars and their planets.",
      },
      {
        operation: "listObjectsAround",
        route: "GET /objects/{identifier}/cone",
        ts: "objects.cone(identifier, { radius })",
        python: "objects.cone(identifier, radius=...)",
        optional: PAGE,
        summary: "Objects within an angle of an object on the sky, nearest first.",
        paged: true,
      },
      {
        operation: "listClassifications",
        route: "GET /objects/{identifier}/classifications",
        ts: "objects.classifications(identifier)",
        python: "objects.classifications(identifier)",
        summary: "Every type SIMBAD assigns an object, with where each came from.",
      },
      {
        operation: "listObjectExoplanetCandidates",
        route: "GET /objects/{identifier}/exoplanet-candidates",
        ts: "objects.exoplanetCandidates(identifier)",
        python: "objects.exoplanet_candidates(identifier)",
        summary: "Gaia DR4's exoplanet candidates around an object.",
      },
    ],
  },
  {
    ts: "sky",
    python: "sky",
    summary: "Searches by position: ICRS right ascension and declination in decimal degrees.",
    methods: [
      {
        operation: "listStarsNearPoint",
        route: "GET /sky/nearby",
        ts: "sky.nearby({ ra, dec, distance, radius })",
        python: "sky.nearby(ra=..., dec=..., distance=..., radius=...)",
        optional: ["has_planets", ...PAGE],
        summary: "Stars within a distance in space of a point, nearest first.",
        paged: true,
      },
      {
        operation: "searchCone",
        route: "GET /sky/cone",
        ts: "sky.cone({ ra, dec, radius })",
        python: "sky.cone(ra=..., dec=..., radius=...)",
        optional: PAGE,
        summary: "Objects within an angle of a point on the sky, nearest first.",
        paged: true,
      },
      {
        operation: "matchPositions",
        route: "POST /sky/match",
        ts: "sky.match({ positions, radius })",
        python: "sky.match(positions=..., radius=...)",
        optional: ["limit"],
        summary: "The objects near each of up to 100 positions, each at its own epoch.",
      },
    ],
  },
  {
    ts: "stars",
    python: "stars",
    summary: "The nearby-stars table (CNS5 and GCNS, to about 100 pc) and the brightest stars.",
    methods: [
      {
        operation: "searchStars",
        route: "GET /stars",
        ts: "stars.search(query?)",
        python: "stars.search(**query)",
        optional: [
          "distance_min",
          "distance_max",
          "g_mag_min",
          "g_mag_max",
          "absolute_g_mag_min",
          "absolute_g_mag_max",
          "bp_rp_min",
          "bp_rp_max",
          "parallax_over_error_min",
          "has_planets",
          "sort",
          "order",
          ...PAGE,
        ],
        summary: "Stars within about 100 pc, filtered and sorted.",
        paged: true,
      },
      {
        operation: "listBrightStars",
        route: "GET /stars/bright",
        ts: "stars.bright(query?)",
        python: "stars.bright(**query)",
        optional: ["hp_mag_max", ...PAGE],
        summary: "The Hipparcos stars, brightest first.",
        paged: true,
      },
      {
        operation: "allStars",
        route: "GET /stars/all",
        ts: "stars.all()",
        python: "stars.all()",
        summary: "Every row of the nearby-stars table at once, about 25 MB.",
        returns: {
          ts: "the Response, an Arrow stream: read it with apache-arrow's tableFromIPC",
          python: "the bytes of an Arrow stream: read them with pyarrow.ipc.open_stream",
        },
      },
    ],
  },
  {
    ts: "exoplanets",
    python: "exoplanets",
    summary: "The NASA Exoplanet Archive's planets, and Gaia DR4's exoplanet candidates.",
    methods: [
      {
        operation: "searchExoplanets",
        route: "GET /exoplanets",
        ts: "exoplanets.search(query?)",
        python: "exoplanets.search(**query)",
        optional: [
          "distance_min",
          "distance_max",
          "host_distance_min",
          "host_distance_max",
          "radius_min",
          "radius_max",
          "mass_min",
          "mass_max",
          "mass_basis",
          "orbital_period_min",
          "orbital_period_max",
          "equilibrium_temperature_min",
          "equilibrium_temperature_max",
          "insolation_flux_min",
          "insolation_flux_max",
          "discovery_method",
          "discovery_year_min",
          "discovery_year_max",
          "calculated",
          "sort",
          "order",
          ...PAGE,
        ],
        summary: "Planets filtered by distance, size, mass, orbit and discovery.",
        paged: true,
      },
      {
        operation: "searchExoplanetCandidates",
        route: "GET /exoplanets/candidates",
        ts: "exoplanets.candidates(query?)",
        python: "exoplanets.candidates(**query)",
        optional: ["method", "flagged", "confirmed", "distance_max", "sort", "order", ...PAGE],
        summary:
          "Gaia DR4's exoplanet candidates, filtered by method, flags, confirmation and distance.",
        paged: true,
      },
      {
        operation: "getExoplanetCandidate",
        route: "GET /exoplanets/candidates/{id}",
        ts: "exoplanets.candidate(id)",
        python: "exoplanets.candidate(id)",
        summary: "One Gaia DR4 exoplanet candidate, with its host and every solution.",
      },
      {
        operation: "allExoplanets",
        route: "GET /exoplanets/all",
        ts: "exoplanets.all()",
        python: "exoplanets.all()",
        summary: "Every planet of the archive's composite table at once, for charts.",
        returns: {
          ts: "the Response, an Arrow stream: read it with apache-arrow's tableFromIPC",
          python: "the bytes of an Arrow stream: read them with pyarrow.ipc.open_stream",
        },
      },
    ],
  },
  {
    ts: "catalogs",
    python: "catalogs",
    summary: "The catalogs behind every value, their releases, and their rows as published.",
    methods: [
      {
        operation: "listCatalogs",
        route: "GET /catalogs",
        ts: "catalogs.list()",
        python: "catalogs.list()",
        summary: "Every catalog, with its release, license and citation.",
      },
      {
        operation: "getCatalog",
        route: "GET /catalogs/{id}",
        ts: "catalogs.get(id)",
        python: "catalogs.get(id)",
        summary: "One catalog, with its columns' documentation.",
      },
      {
        operation: "getCatalogRecord",
        route: "GET /catalogs/{id}/records/{key}",
        ts: "catalogs.record(id, key)",
        python: "catalogs.record(id, key)",
        summary: "One row of a catalog, as published: any Gaia DR3 or DR4 source by its id.",
      },
      {
        operation: "catalogCone",
        route: "GET /catalogs/{id}/cone",
        ts: "catalogs.cone(id, { ra, dec, radius })",
        python: "catalogs.cone(id, ra=..., dec=..., radius=...)",
        optional: [
          "g_mag_min",
          "g_mag_max",
          "parallax_min",
          "parallax_max",
          "parallax_over_error_min",
          ...PAGE,
        ],
        summary: "A catalog's rows within an angle of a point. So far Gaia DR3's.",
        paged: true,
      },
    ],
  },
  {
    ts: "types",
    python: "types",
    summary: "Arcosmos's canonical types and SIMBAD's.",
    methods: [
      {
        operation: "listTypes",
        route: "GET /types",
        ts: "types.list()",
        python: "types.list()",
        summary: "Every canonical type and SIMBAD type, with the mapping between them.",
      },
      {
        operation: "getType",
        route: "GET /types/{otype}",
        ts: "types.get(otype)",
        python: "types.get(otype)",
        summary: "One SIMBAD type, with its ancestors, subtypes and candidates.",
      },
    ],
  },
  {
    ts: "names",
    python: "names",
    summary: "Name completion, for a search box.",
    methods: [
      {
        operation: "completeNames",
        route: "GET /names",
        ts: "names.complete({ q })",
        python: "names.complete(q=...)",
        optional: ["limit"],
        summary: "Objects whose names start with what was typed, best first.",
      },
    ],
  },
  {
    ts: "account",
    python: "account",
    summary: "The account your key belongs to. Not counted toward your quota.",
    methods: [
      {
        operation: "getAccount",
        route: "GET /account",
        ts: "account.get()",
        python: "account.get()",
        summary: "Its plan, this month's quota, its keys and the last 30 days of usage.",
      },
    ],
  },
  {
    ts: "apiKeys",
    python: "api_keys",
    summary:
      "A key's own usage, and revoking it. Keys are created and listed on the website, so those have no method.",
    methods: [
      {
        operation: "getApiKey",
        route: "GET /api-keys/{id}",
        ts: "apiKeys.get(id)",
        python: "api_keys.get(id)",
        summary: "A key, with its usage by route.",
      },
      {
        operation: "revokeApiKey",
        route: "DELETE /api-keys/{id}",
        ts: "apiKeys.revoke(id)",
        python: "api_keys.revoke(id)",
        summary: "Revokes a key at once.",
      },
    ],
  },
];

/** Operations only the website sends, with a signed-in person's session: no SDK method. */
export const WEBSITE_ONLY = ["createApiKey", "listApiKeys"];

export interface SdkError {
  /** The API's error code, which TypeScript's `e.is(code)` narrows by. */
  code: string;
  status: number;
  /** Its class in the Python SDK. */
  python: string;
  /** When it comes, and what the SDKs do with it, in markdown's inline code. */
  meaning: string;
}

/**
 * The errors a key's requests can meet. The website's own (signing in, the key limit) and a
 * body that isn't JSON, which the SDKs never send, are left out.
 */
export const SDK_ERRORS: SdkError[] = [
  {
    code: "ambiguous_identifier",
    status: 300,
    python: "AmbiguousIdentifierError",
    meaning: "The name fits several objects equally well. `details.candidates` lists them.",
  },
  {
    code: "invalid_request",
    status: 400,
    python: "InvalidRequestError",
    meaning: "A parameter is missing, malformed or unknown. `details.issues` says which.",
  },
  {
    code: "api_key_required",
    status: 401,
    python: "ApiKeyRequiredError",
    meaning: "No key was sent.",
  },
  {
    code: "invalid_api_key",
    status: 401,
    python: "InvalidApiKeyError",
    meaning: "The key is malformed, unknown or revoked.",
  },
  {
    code: "forbidden",
    status: 403,
    python: "ForbiddenError",
    meaning: "The key may not read or revoke that key.",
  },
  {
    code: "not_found",
    status: 404,
    python: "NotFoundError",
    meaning: "Nothing goes by that name. `details.suggestions` offers names that look like it.",
  },
  {
    code: "outside_coverage",
    status: 422,
    python: "OutsideCoverageError",
    meaning: "A 3D search on a star beyond the nearby-stars table, about 100 pc.",
  },
  {
    code: "not_a_system",
    status: 422,
    python: "NotASystemError",
    meaning: "`objects.system` on something that isn't a star or a system.",
  },
  {
    code: "no_position",
    status: 422,
    python: "NoPositionError",
    meaning: "`objects.cone` on an object with no position.",
  },
  {
    code: "rate_limited",
    status: 429,
    python: "RateLimitedError",
    meaning: "Too many requests at once. Retried after its `Retry-After`, up to 60 s.",
  },
  {
    code: "quota_exceeded",
    status: 429,
    python: "QuotaExceededError",
    meaning: "This month's quota is spent. Never retried.",
  },
  {
    code: "internal_error",
    status: 500,
    python: "InternalError",
    meaning: "Something failed on the API's side. Never retried.",
  },
  {
    code: "unavailable",
    status: 503,
    python: "UnavailableError",
    meaning: "The API can't answer for now. Retried with backoff.",
  },
];

/** The error codes a key's requests never meet, left out of SDK_ERRORS. */
export const WEBSITE_ERRORS = ["sign_in_required", "key_limit_reached", "unsupported_media_type"];
