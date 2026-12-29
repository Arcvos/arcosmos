"""Every schema the API's responses and request bodies are made of, as TypedDicts.

Generated from Arcosmos API v1 (OpenAPI 3.1.0) by scripts/generate.py: don't
edit by hand. Responses are plain dicts as the API sends them; these say which keys they have.
An inline object is named for where it sits (`NearbyStar.object` is `NearbyStarObject`), and a
list of values the API may add to (an open enum) is written with `| str`.
"""

from __future__ import annotations

from typing import Any, Literal, Never, NotRequired, TypeAlias, TypedDict


class ObjectResponse(TypedDict):
    data: Object
    metadata: ObjectMetadata


class Object(TypedDict):
    id: str
    """Arcosmos's stable id for the object."""
    canonical_name: str
    object_type: str | None
    object_type_source: Source | None
    position: Position | None
    identifiers: list[Identifier]
    relations: list[Relation]
    measurements: list[Measurement]
    derived: list[DerivedValue]
    """
    Values the API computes from `measurements`, each with its method and inputs. Empty when the
    inputs a method needs are missing.

    - `radius` by `angular_diameter_and_parallax`: a star's radius from its measured angular
      diameter and its parallax, `R = (theta / 2) * (1 / parallax)`. In solar radii that is `theta /
      parallax * au / (2 R_sun)`, about `107.516 * theta / parallax` for both in mas, with `au =
      149,597,870.7 km` and the IAU nominal `R_sun = 695,700 km`. One sigma, to first order:
      `sigma_R / R = sqrt((sigma_theta / theta)^2 + (sigma_parallax / parallax)^2)`.
      - The diameter is the most precise limb-darkened diameter (smallest relative error) among
        those that have a published error and lie between 1 and 1.2 times the uniform-disk diameter
        of the same measurement, when it gives one. A limb-darkening correction is never below 1 and
        stays under about 1.12 even for a fully darkened disk, so a value outside that range is not
        a diameter: JMDC has rows whose limb-darkened column holds the ratio of the two. A value
        whose note says its authors revised it in a later publication (`See values Updated in ...`,
        `... with markedly different values`) is skipped too, as are diameters a paper adopted
        rather than measured (2014ApJ...797..119M), three JMDC lists under the wrong star, two their
        own paper gives grounds to doubt (those of beta Sagittae and lambda Herculis,
        1989ApJ...340.1103H), and those of a paper whose errors JMDC copied 10 to 100 times too
        small (2013MNRAS.434..437C).
      - A diameter from the literature compilation (`literature`, values copied by hand from papers)
        comes before any other: its values were chosen for the purpose, such as a red supergiant's
        near-infrared continuum diameter over a broad-band one, which measures the molecular layers
        around the star.
      - The parallax is SIMBAD's, the one it adopts for the star, else the most precise other one.
        It must be positive and at least 5 times its error, beyond which `1 / parallax` is a poor
        distance. When the literature compilation gives a usable parallax or a distance (below), its
        first usable one is used instead.
      - A star whose surface is extended or pulsates (Mira variables, Cepheids, red supergiants) has
        no single size: its diameter depends on the wavelength and the date. The diameter's `basis`
        gives the band and its `note` the catalog's caveats.
    - `radius` by `estimated_angular_diameter_and_parallax`: the same formula and parallax, from an
      angular diameter estimated rather than measured (`angular_diameter_limb_darkened_estimated`,
      from JSDC). It is given only when no measured diameter qualifies, however precise the
      estimate: an estimate rests on relations calibrated on measured diameters. Nor is it given for
      a star with a published radius (a `radius` among its `measurements`, in solar radii and not a
      limit), which comes before it. An estimate whose `angular_diameter_estimate_chi2` is above 5
      is skipped, as JSDC itself flags those. Its error includes 2% for the method's biases. It is
      least reliable for stars unlike those the relations were calibrated on: supergiants, peculiar
      stars and unresolved binaries.
    - `radius` by `angular_diameter_and_distance` or `estimated_angular_diameter_and_distance`: as
      the two above, at a `distance` the literature compilation gives (from a cluster or association
      the star belongs to, or parallaxes averaged): `R = theta * d * au / (2 R_sun)`, about `107.516
      * theta * d` for theta in mas and d in kpc. The compilation lists a distance only where a
      star's radius should be computed at it, so its parallaxes (masers, say) and distances with an
      error come before the catalogs' parallaxes, the first usable one it lists first; an asymmetric
      error counts as its larger side.
    - `radius` by `luminosity_and_temperature`: by the Stefan-Boltzmann law, `R / R_sun = sqrt(L /
      L_sun) * (5772 K / T)^2`, with the IAU nominal solar temperature, from a luminosity (or
      `log_luminosity`) and an effective temperature that one publication in the literature
      compilation gives together. One sigma: `sigma_R / R = sqrt((sigma_L / 2L)^2 + (2 sigma_T /
      T)^2)`, or null when either has no error. A `log_luminosity` converts to `L` with each end of
      its error, `10^(log L + sigma)` and `10^(log L - sigma)`, and the larger side is `sigma_L`.
      Among several publications, the first luminosity the compilation lists whose publication also
      gives a temperature. It is given only when no angular diameter can be placed: the luminosity
      rests on the distance and extinction its paper assumed, and the temperature on a model, so it
      is the least direct.
    - `distance`, the object's distance from the Sun in parsecs, from one measurement:
      - by `parallax`: `1000 / parallax` for the parallax in mas, with one sigma `d * sigma_parallax
        / parallax`. No zero-point correction is applied, Gaia DR4's included.
      - by `published_distance`: a published `distance` in pc, kpc or ly, converted to parsecs.
      - The measurement is the one the `radius` was computed at, when it was computed from an
        angular diameter, so the two agree. Else the one a radius would be computed at: the
        literature compilation's first usable parallax or distance, else SIMBAD's parallax, else the
        most precise other parallax, Gaia DR4's included, each at least 5 times its error. Else the
        first `distance` published, with or without an error. None is given when none of those is
        known: a parallax under 5 sigma gives no distance.

    The error of an input is its symmetric error, or the larger side of an asymmetric one; an error
    of zero counts as none. At most one `radius` is given, by the first method above that has its
    inputs, and at most one `distance`.

    Where the literature compilation gives several values of an input, its curators decide which is
    used by the order they list them in, not by their precision: a value superseded by a better
    measurement never leads, a more direct method comes first (a parallax before a kinematic
    distance, a temperature fitted to a spectrum before one adopted), published values come before
    preprints, and then the more precise and the newer. The values passed over are still listed in
    `measurements`.
    """
    sources: list[CatalogRecord]


class Source(TypedDict):
    """Where a value comes from."""

    catalog: str
    """The catalog the value comes from. `metadata.catalogs` describes it."""
    release: str | None
    """The catalog release the value was read from."""
    record: NotRequired[str]
    """
    The record's key in the catalog: a SIMBAD oid, a planet or host name, a source id, a JMDC star
    name, a HIP number.
    """


class Position(TypedDict):
    ra: float
    dec: float
    unit: Literal["deg"]
    frame: str | None
    epoch: float | None
    """A Julian year; null when the source does not state it."""
    uncertainty: ErrorEllipse | None
    quality: NotRequired[str]
    reference: NotRequired[Reference]
    source: Source | None


class ErrorEllipse(TypedDict):
    """An error ellipse."""

    kind: Literal["error_ellipse"]
    major: float | None
    minor: float | None
    angle_deg: float | None
    """Position angle of the major axis, east of north."""
    unit: str


class Reference(TypedDict):
    """The publication a value comes from: an ADS bibcode, or a citation with a link."""

    bibcode: NotRequired[str]
    label: NotRequired[str]
    url: NotRequired[str]


class IdentifierSource(TypedDict):
    """A source that lists the identifier, and how it was linked to the object."""

    catalog: str
    """The catalog the value comes from. `metadata.catalogs` describes it."""
    release: str | None
    """The catalog release the value was read from."""
    record: NotRequired[str]
    """
    The record's key in the catalog: a SIMBAD oid, a planet or host name, a source id, a JMDC star
    name, a HIP number.
    """
    confidence: float
    method: str


class Identifier(TypedDict):
    """One identifier as written, with every source that lists it."""

    identifier: str
    namespace: str
    """The catalog or scheme the identifier belongs to."""
    sources: list[IdentifierSource]


class Relation(TypedDict):
    relation: Literal["orbits", "orbited_by"] | str
    object: ObjectSummary
    confidence: float
    method: str
    source: Source


class ObjectSummary(TypedDict):
    id: str
    canonical_name: str
    object_type: str | None


class Measurement(TypedDict):
    """
    One value from one catalog record, exactly as published. Values are never converted, averaged or
    combined: a SIMBAD parallax and a CNS5 parallax are two measurements. A value the catalog leaves
    empty is omitted, never zeroed.
    """

    quantity: str
    """
    What was measured: parallax, proper_motion_ra, proper_motion_dec, radial_velocity, redshift,
    distance, effective_temperature, radius, mass, minimum_mass, metallicity, luminosity,
    log_luminosity, log_surface_gravity, age, orbital_period, semi_major_axis, eccentricity,
    inclination, equilibrium_temperature, insolation_flux, spectral_type, morphological_type,
    classification, angular_size_major_axis, angular_size_minor_axis, angular_size_position_angle,
    angular_diameter_limb_darkened, angular_diameter_uniform_disk,
    angular_diameter_limb_darkened_estimated, angular_diameter_estimate_chi2,
    magnitude_<system>_<band> (`magnitude_gaia_g`), magnitude_<band> (`magnitude_v`),
    color_<system>_<band>_<band> (`color_johnson_b_v`), and others. A magnitude named by its band
    alone (`magnitude_u`, `_b`, `_v`, `_r`, `_i`, `_j`, `_h`, `_k`) is one of SIMBAD's, compiled
    from the paper its reference names, so the band's exact system varies with the paper (R and I
    Johnson's or Cousins', J, H and K 2MASS's or another survey's). Its `basis`, where SIMBAD gives
    one, says whether it is a Vega or an AB magnitude. `classification` is the catalog's own code
    for the object's type (SIMBAD's main type, such as `LP?`), not the canonical type an object's
    `object_type` gives. `proper_motion_ra` is mu_alpha* = mu_alpha cos(dec). A star's angular
    diameter is limb-darkened when corrected for its darker edge, the diameter of the star itself; a
    uniform disk fitted to the data is a few percent smaller, depending on the wavelength. An
    `_estimated` diameter was not measured: JSDC computes it from the star's magnitudes and spectral
    type, through surface-brightness relations calibrated on measured diameters, and
    `angular_diameter_estimate_chi2` says how far its estimates from different pairs of magnitudes
    disagree. Gaia DR4's astrophysical parameters are model estimates too, so each quantity ends in
    `_estimated`: `effective_temperature_estimated`, `log_surface_gravity_estimated`,
    `metallicity_estimated`, `distance_estimated`, `extinction_gaia_g_estimated`,
    `reddening_gaia_bp_rp_estimated`, `radius_estimated`, `luminosity_estimated`, `mass_estimated`,
    `age_estimated`, `evolutionary_stage_estimated` and `spectral_type_estimated`. Their `basis`
    names the pipeline (GSP-Phot, FLAME, ESP-UCD, ESP-ELS), and their uncertainty is the 16th and
    84th percentiles ESA publishes (`percentiles`), or none where ESA gives none. Gaia DR4 also
    gives `parallax_zero_point`, ESA's tentative zero-point for the source, to subtract from its
    parallax before computing a distance; `class_probability_star`, `_quasar` and `_galaxy`
    (probabilities, not classifications); and `photometric_variability`, its variability flag. Gaia
    DR4's exoplanet candidates (`GET /exoplanets/candidates`) add an orbit's elements as its
    solution publishes them: `argument_of_periastron`, `longitude_of_ascending_node`,
    `photocentre_semi_major_axis` (the orbit of the light's centre on the sky, an angle),
    `radial_velocity_semi_amplitude` (the primary's), and `transit_duration`; from nss_masses, the
    companion's `mass` and the primary's `host_mass`, and ESA's `exoplanet_candidate_probability`
    and `low_mass_companion_probability` (that the companion is below 20 and 80 Jupiter masses).
    """
    value: float | str
    """The value as published."""
    unit: str | None
    """
    Written one way for every catalog: deg, arcmin, mas, mas/yr, km/s, km, pc, kpc, AU, d, Gyr, K,
    mag, dex, R_earth, M_earth, R_sun, M_sun, L_sun, S_earth (flux relative to Earth's),
    log10(L_sun), log10(cm/s^2), M_jup, yr, W. Null for a dimensionless value or a label.
    """
    uncertainty: SymmetricUncertainty | AsymmetricUncertainty | ErrorEllipse | PercentileUncertainty | None
    limit: NotRequired[Literal["upper", "lower"]]
    """Set when the value is a limit rather than a measurement."""
    basis: NotRequired[str]
    """What the value is of, or how it was obtained, in the catalog's words."""
    quality: NotRequired[str]
    """The catalog's quality grade for the value (SIMBAD: A best to E worst)."""
    note: NotRequired[str]
    """
    The catalog's note on the value or the object, as published. JMDC's say how a diameter was
    derived and flag doubtful values, pulsating stars and binaries.
    """
    reference: NotRequired[Reference]
    source: Source


class SymmetricUncertainty(TypedDict):
    """A one-sigma error, in the value's unit."""

    kind: Literal["symmetric"]
    value: float


class AsymmetricUncertainty(TypedDict):
    """Upper and lower errors, in the value's unit."""

    kind: Literal["asymmetric"]
    plus: float | None
    """The upper error (>= 0), as published."""
    minus: float | None
    """The lower error (<= 0), as published."""


class PercentileUncertainty(TypedDict):
    """16th and 84th percentiles of a distribution whose median is the value."""

    kind: Literal["percentiles"]
    p16: float | None
    p84: float | None


class DerivedValue(TypedDict):
    """
    A value the API computes from published measurements, not one a catalog publishes. It names its
    method and its inputs, so it can be checked and recomputed.
    """

    quantity: str
    """What the value is: so far `radius` or `distance`."""
    value: float
    """The value as computed, in full."""
    unit: str
    """Written as for measurements."""
    uncertainty: SymmetricUncertainty | None
    """
    One sigma, propagated to first order from the published errors of the inputs. Null when an input
    has no error.
    """
    method: Literal["angular_diameter_and_parallax", "angular_diameter_and_distance", "estimated_angular_diameter_and_parallax", "estimated_angular_diameter_and_distance", "luminosity_and_temperature", "parallax", "published_distance"] | str
    """How the value was computed. The field that holds it describes each method."""
    inputs: list[Measurement]
    """
    The published measurements the value was computed from, exactly as `measurements` lists them,
    with their sources and references.
    """


class CatalogRecordMatch(TypedDict):
    method: str
    """How the record was matched to the object."""
    confidence: float


class CatalogRecord(TypedDict):
    """A catalog record matched to the object."""

    catalog: str
    release: str | None
    record: str
    match: CatalogRecordMatch


class ObjectMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str
    resolution: Resolution
    catalogs: list[Catalog]


class ResolutionById(TypedDict):
    query: str
    method: Literal["object_id"]
    merged_from: NotRequired[str]
    """Set when the requested id was merged into this object."""


class ResolutionByIdentifier(TypedDict):
    query: str
    method: Literal["identifier"]
    matched_identifier: str
    namespace: str
    match: Literal["alias", "name_variant", "name", "loose"] | str
    """
    How the query relates to the object's own names: `name` is one of them as written (ignoring case
    and spaces), `name_variant` another spelling of one, `alias` another of its identifiers. `loose`
    matched only with spaces and punctuation ignored (`Stephenson 218` for Stephenson 2-18), which
    is tried among names, not designations, and only when nothing matches otherwise.
    """
    confidence: float
    matched_by: str
    source_catalog: str
    chosen_by: NotRequired[Literal["citations"] | str]
    """
    Set when other objects match the query as well as this one, and it was chosen because SIMBAD
    lists at least 10 times as many publications for it as for the next ("M 87" is the galaxy). They
    are in `other_candidates`, with their `citations`. Without such a lead, the query is ambiguous.
    """
    other_candidates: list[Candidate]


class Candidate(TypedDict):
    """Another object the query could name."""

    id: str
    canonical_name: str
    object_type: str | None
    matched_identifier: str
    match: Literal["alias", "name_variant", "name", "loose"] | str
    confidence: float
    citations: int | None
    """
    How many publications SIMBAD lists for the object, a measure of how studied it is. Null for an
    object without a SIMBAD record.
    """


class Catalog(TypedDict):
    """
    A catalog a response draws on, with the release read and what its license asks of you. SIMBAD's
    ODbL requires attribution.
    """

    id: str
    name: str
    provider: str
    release: str | None
    """The catalog's active release, the one read."""
    license: str | None
    citation: str | None
    """How the catalog asks to be cited."""
    homepage_url: str | None


class AmbiguousIdentifierErrorDetails(TypedDict):
    candidates: list[Candidate]


class AmbiguousIdentifierErrorBody(TypedDict):
    code: Literal["ambiguous_identifier"]
    message: str
    details: AmbiguousIdentifierErrorDetails


class AmbiguousIdentifierError(TypedDict):
    error: AmbiguousIdentifierErrorBody


class InvalidRequestErrorDetailsIssue(TypedDict):
    path: str
    message: str


class InvalidRequestErrorDetails(TypedDict):
    target: str
    """The part of the request that failed: param, query, json or header."""
    issues: list[InvalidRequestErrorDetailsIssue]


class InvalidRequestErrorBody(TypedDict):
    code: Literal["invalid_request"]
    message: str
    details: InvalidRequestErrorDetails


class InvalidRequestError(TypedDict):
    """The request failed validation. `details.issues` says what is wrong."""

    error: InvalidRequestErrorBody


class ApiKeyRequiredErrorBody(TypedDict):
    code: Literal["api_key_required"]
    message: str


class ApiKeyRequiredError(TypedDict):
    """The request sent no API key. Every route needs one."""

    error: ApiKeyRequiredErrorBody


class InvalidApiKeyErrorBody(TypedDict):
    code: Literal["invalid_api_key"]
    message: str


class InvalidApiKeyError(TypedDict):
    """The request sent an API key that is malformed, unknown or revoked."""

    error: InvalidApiKeyErrorBody


class UnknownIdentifierErrorDetails(TypedDict):
    """Given for a name or designation; not for an object id."""

    suggestions: list[Suggestion]
    """
    Objects whose names look like the identifier ("Betelguese" suggests Betelgeuse), most alike
    first, up to 5. Only names are compared, not designations; empty when none is close.
    """


class UnknownIdentifierErrorBody(TypedDict):
    code: Literal["not_found"]
    message: str
    details: NotRequired[UnknownIdentifierErrorDetails]
    """Given for a name or designation; not for an object id."""


class UnknownIdentifierError(TypedDict):
    """
    No object is known by the identifier, even ignoring case, spacing and punctuation.
    `details.suggestions` offers names that look like it; none is taken for it.
    """

    error: UnknownIdentifierErrorBody


class Suggestion(TypedDict):
    """
    An object whose name looks like a query nothing matched. A suggestion, not a match: resolve it
    by its id.
    """

    id: str
    canonical_name: str
    object_type: str | None
    name: str
    """The name of the object that looks like the query."""
    similarity: float
    """
    How alike the name and the query are, from 0.3 to 1: the trigram similarity of the two with
    spaces and punctuation removed.
    """
    citations: int | None
    """How many publications SIMBAD lists for the object. Null without a SIMBAD record."""


class RateLimitedErrorBody(TypedDict):
    code: Literal["rate_limited"]
    message: str


class RateLimitedError(TypedDict):
    """
    The key made too many requests in a short time, or the address sent too many keys that don't
    work. Retry after the seconds `Retry-After` gives.
    """

    error: RateLimitedErrorBody


class QuotaExceededErrorDetails(TypedDict):
    plan: str
    """The account's plan."""
    limit: int
    """Requests the plan allows a month."""
    used: int
    """Requests counted this month."""
    resets_at: str
    """When the next month starts, in UTC."""


class QuotaExceededErrorBody(TypedDict):
    code: Literal["quota_exceeded"]
    message: str
    details: QuotaExceededErrorDetails


class QuotaExceededError(TypedDict):
    """
    The account has used the requests its plan allows this month. `Retry-After` gives the seconds
    until the next month starts.
    """

    error: QuotaExceededErrorBody


class InternalErrorBody(TypedDict):
    code: Literal["internal_error"]
    message: str


class InternalError(TypedDict):
    error: InternalErrorBody


class UnavailableErrorBody(TypedDict):
    code: Literal["unavailable"]
    message: str


class UnavailableError(TypedDict):
    error: UnavailableErrorBody


class PlanetsResponse(TypedDict):
    data: list[Planet]
    metadata: PlanetsMetadata


class PlanetRelation(TypedDict):
    """
    How the planet is known to orbit the target: the catalog that says so, and how it was linked.
    """

    confidence: float
    method: str
    source: Source


class Planet(TypedDict):
    id: str
    canonical_name: str
    object_type: str | None
    relation: PlanetRelation
    """
    How the planet is known to orbit the target: the catalog that says so, and how it was linked.
    """
    measurements: list[Measurement]


class PlanetsMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str
    resolution: Resolution
    target: ObjectSummary
    catalogs: list[Catalog]


class NearbyResponse(TypedDict):
    data: list[NearbyStar]
    metadata: NearbyMetadata


class NearbyStarObject(TypedDict):
    """The Arcosmos object for the star, when one is known. Request it from /objects by id."""

    id: str
    canonical_name: str
    object_type: str | None
    matched_by: Literal["catalog_record", "shared_gaia_dr3"] | str
    """
    `catalog_record`: identity sync linked this catalog record to the object. `shared_gaia_dr3`:
    SIMBAD lists the star's Gaia DR3 source for the object.
    """


class NearbyStarDesignations(TypedDict):
    cns5: int | None
    gj: str | None
    """Gliese-Jahreiss number, from CNS5."""
    component: str | None
    """Component of a multiple system, from CNS5."""
    hip: int | None
    gaia_dr3: str | None
    """Gaia DR3 source_id, as a string (it exceeds 2^53)."""


class NearbyStar(TypedDict):
    """
    A star found by a 3D search. `distance` is from the search center and `distance_from_sun` from
    the Sun; both are derived from parallaxes (see Distance), not published. `photometry` is as `GET
    /stars` gives it.
    """

    object: NearbyStarObject | None
    designations: NearbyStarDesignations
    position: StarPosition | None
    """As published. Null for the Sun."""
    parallax: Parallax | None
    """As published. Null for the Sun."""
    distance: Distance
    distance_from_sun: Distance
    planet_count: int
    """
    How many planets the NASA Exoplanet Archive lists for the star (so 0 for the Sun, whose planets
    come from the Solar System compilation). `/objects/{id}/planets` lists them, the Sun's too.
    """
    photometry: StarPhotometry
    source: Source


class StarPosition(TypedDict):
    ra: float
    dec: float
    unit: Literal["deg"]
    frame: Literal["ICRS"]
    epoch: float | None
    """The epoch of the published position, as a Julian year."""


class Parallax(TypedDict):
    value: float
    unit: Literal["mas"]
    uncertainty: SymmetricUncertainty | None


class Distance(TypedDict):
    """
    A distance derived from parallax (1000 / parallax in mas), not published by a catalog. Its
    uncertainty is propagated to first order from the parallax errors; null when an error is
    missing.
    """

    value: float
    unit: Literal["pc"]
    uncertainty: SymmetricUncertainty | None


class StarPhotometry(TypedDict):
    """
    Gaia G, BP and RP as published, CNS5's G and G - RP from Hipparcos for the stars Gaia has no G
    for, and the color and absolute magnitudes derived from them.
    """

    g_mag: Magnitude | None
    """
    Gaia G, as the row's catalog publishes it. CNS5 rows: CNS5's `Gmag`, Gaia EDR3 G as corrected by
    CNS5 (for a source in both catalogs it differs from GCNS's by up to about 0.03 mag, at G near
    20), with CNS5's error. GCNS rows: Gaia EDR3 `phot_g_mean_mag`, whose error GCNS gives only as a
    flux over error ratio, which this table does not carry, so `uncertainty` is null. Null when
    there is no Gaia G: stars too bright for Gaia (Sirius A, Vega, Altair), most of which have
    `g_mag_from_hip` instead, and others Gaia did not measure.
    """
    bp_mag: Magnitude | None
    """
    Gaia EDR3 BP, as the row's catalog publishes it. The nearby-stars table does not carry its
    error, so `uncertainty` is null; `GET /objects/{identifier}` lists CNS5's BP with its error.
    """
    rp_mag: Magnitude | None
    """Gaia EDR3 RP, as the row's catalog publishes it. Its error is not carried either."""
    bp_rp: DerivedMagnitude | None
    """
    Derived: the color `BP - RP`, `bp_mag` minus `rp_mag`, to 1e-9 mag (the magnitudes have at most
    7 decimals, so this is their exact decimal difference: 4.7995 - 3.3206 is 1.4789). `uncertainty`
    is null because BP's and RP's errors are not carried. No reddening correction is applied. Null
    when either magnitude is missing.
    """
    absolute_g_mag: AbsoluteMagnitude | None
    """
    Derived: the absolute G magnitude `M_G = G + 5 log10(parallax / mas) - 10`, which is `G - 5
    log10(d / 10 pc)` at `d = 1000 / parallax`. Its one sigma, to first order, is `sqrt(sigma_G^2 +
    (5 / ln(10) * sigma_parallax / parallax)^2)`. `uncertainty` is null when G's error is not
    available (every GCNS row); `parallax_uncertainty` still gives the parallax term. The parallax
    may come from another source than G: CNS5 adopts one parallax per star (Gaia, Hipparcos or
    ground-based). No extinction correction (see `GET /stars`). Null unless the star has both G and
    a parallax.
    """
    g_mag_from_hip: Magnitude | None
    """
    G estimated from Hipparcos photometry, as CNS5 publishes it (`GHIPmag`: the Hipparcos Hp
    magnitude converted to the G band), with CNS5's error. Not a Gaia measurement, and not
    interchangeable with `g_mag`: CNS5 gives it only for the Hipparcos stars it has no Gaia G for,
    such as Sirius A, Vega and Altair, about 140 rows, so a star has one or the other. Null on every
    other row, GCNS's included.
    """
    g_rp_from_hip: Magnitude | None
    """
    The color G - RP computed from Hipparcos V and I, as CNS5 publishes it (`G-RPHIP`), with CNS5's
    error. Given for the same stars as `g_mag_from_hip`, which have no Gaia BP or RP, so no `bp_rp`.
    Not the same color as `bp_rp`: G - RP spans about a third of BP - RP's range for the same stars.
    """
    absolute_g_mag_from_hip: AbsoluteMagnitude | None
    """
    Derived: the absolute G magnitude as `absolute_g_mag` gives it, from `g_mag_from_hip` instead of
    Gaia G, `g_mag_from_hip + 5 log10(parallax / mas) - 10`, with the same first-order uncertainty
    from CNS5's error for `g_mag_from_hip`. `GET /stars` bounds and sorts on `absolute_g_mag` alone.
    Null unless the star has `g_mag_from_hip` and a parallax.
    """


class Magnitude(TypedDict):
    """
    A magnitude as a catalog publishes it, never converted. The star's `source` names the catalog
    and record.
    """

    value: float
    unit: Literal["mag"]
    uncertainty: SymmetricUncertainty | None
    """
    The one-sigma error as the catalog publishes it; null when it publishes none, or when the
    nearby-stars table does not carry it (see the field).
    """


class DerivedMagnitude(TypedDict):
    """
    A magnitude or color the API computes from published values, not one a catalog publishes. The
    field that holds it states the method.
    """

    value: float
    unit: Literal["mag"]
    uncertainty: SymmetricUncertainty | None
    """
    One sigma, propagated to first order from the published errors of the inputs. Null when an
    input's error is not available (see the field).
    """


class AbsoluteMagnitude(TypedDict):
    """An absolute magnitude the API derives from an apparent magnitude and a parallax."""

    value: float
    unit: Literal["mag"]
    uncertainty: SymmetricUncertainty | None
    """
    One sigma, propagated to first order from the published errors of the inputs. Null when an
    input's error is not available (see the field).
    """
    parallax_uncertainty: SymmetricUncertainty | None
    """
    The parallax's share of the uncertainty alone, `5 / ln(10) * sigma_parallax / parallax` (about
    `2.1715 / parallax_over_error`). It is given even when G's error is not, and is then usually
    most of the full uncertainty: Gaia G errors here are under 0.004 mag for nine stars in ten,
    while the parallax share is about 0.0075 mag for the median GCNS star. Null when the parallax
    has no published error.
    """


class NearbyMetadataQueryRadius(TypedDict):
    value: float
    unit: Literal["pc", "ly"]
    pc: float
    """In parsecs."""


class NearbyMetadataQuery(TypedDict):
    radius: NearbyMetadataQueryRadius
    has_planets: bool
    """Whether only stars with known planets were returned."""


class NearbyMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str
    resolution: Resolution
    target: ObjectSummary
    catalogs: list[Catalog]
    center: NearbyCenter
    query: NearbyMetadataQuery
    coverage: Coverage
    page: Page


class NearbyCenter(TypedDict):
    """The star in the nearby-stars table that stands for an object."""

    object: ObjectSummary
    via: Literal["target", "host_star"] | str
    """`host_star` when the object asked for is a planet, so the star it orbits stands in for it."""
    position: StarPosition | None
    """Null for the Sun."""
    distance_from_sun: Distance
    source: Source


class Coverage(TypedDict):
    """
    The nearby-stars table covers a sphere of `volume_radius_pc` around the Sun.
    `sphere_inside_volume` is false when part of the search sphere lies beyond it, so stars there
    are missing from the results.
    """

    volume_radius_pc: float
    sphere_inside_volume: bool


class Page(TypedDict):
    """Results come in pages, in a fixed order."""

    limit: int
    total: int
    """How many results the query has across all pages."""
    next_cursor: str | None
    """Pass as `cursor` to get the next page. Null on the last page."""


class OutsideCoverageErrorBody(TypedDict):
    code: Literal["outside_coverage"]
    message: str


class OutsideCoverageError(TypedDict):
    error: OutsideCoverageErrorBody


class PointNearbyResponse(TypedDict):
    data: list[NearbyStar]
    metadata: PointNearbyMetadata


class PointNearbyMetadataQueryDistance(TypedDict):
    value: float
    unit: Literal["pc", "ly"]
    pc: float
    """In parsecs."""


class PointNearbyMetadataQueryRadius(TypedDict):
    value: float
    unit: Literal["pc", "ly"]
    pc: float
    """In parsecs."""


class PointNearbyMetadataQuery(TypedDict):
    ra: float
    dec: float
    distance: PointNearbyMetadataQueryDistance
    radius: PointNearbyMetadataQueryRadius
    has_planets: bool
    """Whether only stars with known planets were returned."""


class PointNearbyMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str
    center: PointCenter
    query: PointNearbyMetadataQuery
    coverage: Coverage
    page: Page
    catalogs: list[Catalog]


class PointCenter(TypedDict):
    """The point the search is centered on, as given (its uncertainty is null)."""

    position: StarPosition
    distance_from_sun: Distance


DistanceBetweenResponseData = TypedDict(
    "DistanceBetweenResponseData",
    {
        "distance": "Distance",
        "from": "NearbyCenter",
        "to": "NearbyCenter",
    },
)
"""
`distance` is the straight-line distance between the two stars, derived from their parallaxes (see
Distance).
"""


class DistanceBetweenResponse(TypedDict):
    data: DistanceBetweenResponseData
    """
    `distance` is the straight-line distance between the two stars, derived from their parallaxes
    (see Distance).
    """
    metadata: DistanceBetweenMetadata


DistanceBetweenMetadataResolution = TypedDict(
    "DistanceBetweenMetadataResolution",
    {
        "from": "Resolution",
        "to": "Resolution",
    },
)


class DistanceBetweenMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str
    resolution: DistanceBetweenMetadataResolution
    catalogs: list[Catalog]


class ResolveResponse(TypedDict):
    data: list[ResolveEntry]
    """One entry per identifier sent, in the same order."""
    metadata: ResolveMetadata


class ResolvedIdentifier(TypedDict):
    query: str
    """The identifier as sent."""
    status: Literal["resolved"]
    object: ObjectSummary
    position: Position | None
    """
    The object's position, as `GET /objects/{identifier}` gives it: as published, at the epoch
    stated, with no proper motion applied. Null when no hosted catalog gives one.
    """
    resolution: Resolution


class AmbiguousIdentifier(TypedDict):
    query: str
    status: Literal["ambiguous"]
    message: str
    candidates: list[Candidate]
    """The objects it could name. Resolve one by its id."""


class UnknownIdentifier(TypedDict):
    query: str
    status: Literal["not_found"]
    message: str
    suggestions: NotRequired[list[Suggestion]]
    """
    For a name or designation: objects whose names look like it, most alike first, up to 5.
    Suggestions, not matches: resolve one by its id.
    """


class InvalidIdentifier(TypedDict):
    query: str
    status: Literal["invalid"]
    message: str


class ResolveMetadataCounts(TypedDict):
    resolved: int
    ambiguous: int
    not_found: int
    invalid: int


class ResolveMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str
    counts: ResolveMetadataCounts
    catalogs: list[Catalog]
    """The catalogs the identifiers were matched in, and those the positions come from."""


class UnsupportedMediaTypeErrorBody(TypedDict):
    code: Literal["unsupported_media_type"]
    message: str


class UnsupportedMediaTypeError(TypedDict):
    error: UnsupportedMediaTypeErrorBody


class ResolveRequest(TypedDict):
    identifiers: list[str]


class HierarchyResponse(TypedDict):
    data: list[HierarchyLink]
    metadata: HierarchyMetadata


class HierarchyLink(TypedDict):
    """One link in SIMBAD's hierarchy, seen from the target."""

    object: ObjectSummary
    membership: int | None
    """
    SIMBAD's membership probability, in percent, as published. Null when SIMBAD gives none. A
    handful of SIMBAD links carry values above 100; they are passed through unchanged.
    """
    reference: Reference | None
    """The paper that established the link."""
    source: Source


class HierarchyMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str
    resolution: Resolution
    target: ObjectSummary
    catalogs: list[Catalog]
    page: Page


class SolutionsResponse(TypedDict):
    data: list[Solution]
    metadata: SolutionsMetadata


class Solution(TypedDict):
    """One published parameter set."""

    kind: Literal["planet", "star"] | str
    """
    `planet`: a planet's orbital and physical parameters from one paper. `star`: a host star's
    parameters from one paper.
    """
    name: str
    """The planet or star, as the archive names it."""
    reference: Reference | None
    """The paper the parameter set comes from."""
    default: bool | None
    """
    Whether the archive uses this set as the planet's default. Null for star sets, which the archive
    doesn't rank.
    """
    published: str | None
    """Publication month, as the archive gives it."""
    measurements: list[Measurement]
    """
    The values this paper reports. Each measurement's `reference` is the paper; a star set's
    distance has its own reference. `source` names the catalog and release but no `record`: the
    archive's per-paper rows have no published key, so a set is identified by `name` and
    `reference`. (`/catalogs/nasa-exoplanet-archive/records/{name}` is the composite row, which
    holds the values `GET /objects/{identifier}` shows, not these.)
    """


class SolutionsMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str
    resolution: Resolution
    target: ObjectSummary
    catalogs: list[Catalog]


class SystemResponseData(TypedDict):
    system: StarSystem | None
    """The system the stars belong to. Null for a single star."""
    stars: list[SystemStar]
    """The system's stars, by membership then name; a single star when there is no system."""
    system_planets: list[Planet]
    """
    Planets that orbit the system as a whole: circumbinary planets, or planets the NASA Exoplanet
    Archive lists under the system's name rather than one of its stars.
    """


class SystemResponse(TypedDict):
    data: SystemResponseData
    metadata: SystemMetadata


class StarSystem(TypedDict):
    """
    The object SIMBAD uses for the system: a multiple-star object, or the star its components are
    filed under.
    """

    object: ObjectSummary
    measurements: list[Measurement]


class SystemStar(TypedDict):
    """One star of the system, with its measurements and planets."""

    object: ObjectSummary
    membership: int | None
    """
    SIMBAD's membership probability for the star in the system, in percent, as published. Null for a
    single star, or when SIMBAD gives none.
    """
    reference: Reference | None
    """The paper that places the star in the system. Null for a single star."""
    measurements: list[Measurement]
    planets: list[Planet]
    """Planets that orbit this star, ordered by orbital period."""


class SystemMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str
    resolution: Resolution
    target: ObjectSummary
    catalogs: list[Catalog]
    found_by: Literal["target", "host_star", "parent"] | str
    """
    How the system was reached from the target: `target` (it is the star or the system), `host_star`
    (it is a planet, so its host star was used), `parent` (it is a star that SIMBAD places in a
    stellar object, the system). A planet whose host is in a system gives `host_star`.
    """
    stars_truncated: bool
    """True when the system has more than 50 stars and only the first 50 are listed."""


class NotASystemErrorBody(TypedDict):
    code: Literal["not_a_system"]
    message: str


class NotASystemError(TypedDict):
    error: NotASystemErrorBody


class SkyConeResponse(TypedDict):
    data: list[ConeMatch]
    metadata: SkyConeMetadata


class ConeMatchSeparation(TypedDict):
    """
    Derived: the great-circle angle from the center to `position`. No uncertainty is given;
    `position.uncertainty` is the position's own.
    """

    value: float
    unit: Literal["arcsec"]


class ConeMatch(TypedDict):
    """An object within the cone, with the position it was matched on."""

    object: ObjectSummary
    separation: ConeMatchSeparation
    """
    Derived: the great-circle angle from the center to `position`. No uncertainty is given;
    `position.uncertainty` is the position's own.
    """
    position: ConePosition
    source: Source


class ConePosition(TypedDict):
    """The position an object was matched on, as its catalog publishes it."""

    ra: float
    dec: float
    unit: Literal["deg"]
    frame: str | None
    epoch: float | None
    """
    The epoch of the position, as a Julian year. SIMBAD positions are at J2000; no proper motion is
    applied to any position.
    """
    uncertainty: ErrorEllipse | None
    """The published error ellipse, in mas, when there is one."""
    quality: str | None
    """SIMBAD's position quality, A (best) to E."""
    reference: Reference | None
    """The paper the position comes from."""


class SkyConeMetadataCenter(TypedDict):
    ra: float
    dec: float
    unit: Literal["deg"]
    frame: Literal["ICRS"]


class SkyConeMetadataQueryRadius(TypedDict):
    value: float
    unit: Literal["arcsec", "arcmin", "deg"]
    deg: float
    """The radius in degrees."""


class SkyConeMetadataQuery(TypedDict):
    radius: SkyConeMetadataQueryRadius


class SkyConeMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str
    center: SkyConeMetadataCenter
    query: SkyConeMetadataQuery
    page: Page
    catalogs: list[Catalog]


class ObjectConeResponse(TypedDict):
    data: list[ConeMatch]
    metadata: ObjectConeMetadata


class ObjectConeMetadataCenter(TypedDict):
    """
    The position the cone is drawn on: the target's SIMBAD position (J2000), the same kind as almost
    every position searched, or the target's own position when SIMBAD has none.
    """

    ra: float
    dec: float
    unit: Literal["deg"]
    frame: str | None
    epoch: float | None
    source: Source


class ObjectConeMetadataQueryRadius(TypedDict):
    value: float
    unit: Literal["arcsec", "arcmin", "deg"]
    deg: float
    """The radius in degrees."""


class ObjectConeMetadataQuery(TypedDict):
    radius: ObjectConeMetadataQueryRadius


class ObjectConeMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str
    resolution: Resolution
    target: ObjectSummary
    catalogs: list[Catalog]
    center: ObjectConeMetadataCenter
    """
    The position the cone is drawn on: the target's SIMBAD position (J2000), the same kind as almost
    every position searched, or the target's own position when SIMBAD has none.
    """
    query: ObjectConeMetadataQuery
    page: Page


class NoPositionErrorBody(TypedDict):
    code: Literal["no_position"]
    message: str


class NoPositionError(TypedDict):
    error: NoPositionErrorBody


class CatalogsResponse(TypedDict):
    data: list[CatalogSummary]
    metadata: CatalogsMetadata


class CatalogSummary(TypedDict):
    """
    A hosted catalog. `release` is its active release, the one the API reads now; it is null while a
    catalog has none. `license` is null when the publisher states none.
    """

    id: str
    name: str
    provider: str
    release: str | None
    """The catalog's active release, the one read."""
    license: str | None
    citation: str | None
    """How the catalog asks to be cited."""
    homepage_url: str | None
    description: str | None
    """What the catalog contains."""
    hosting: Literal["full", "subset", "on_demand"] | str
    """
    How much of the catalog Arcosmos holds. `full`: every row of the release, so a record missing
    here is missing from the catalog. `subset`: part of it (some columns or rows); `tables` says
    which columns. `on_demand`: fetched from the publisher when a request needs it.
    """


class CatalogsMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str


class CatalogResponse(TypedDict):
    data: CatalogDetail
    metadata: CatalogsMetadata


class CatalogDetail(TypedDict):
    """
    A hosted catalog. `release` is its active release, the one the API reads now; it is null while a
    catalog has none. `license` is null when the publisher states none.
    """

    id: str
    name: str
    provider: str
    release: str | None
    """The catalog's active release, the one read."""
    license: str | None
    citation: str | None
    """How the catalog asks to be cited."""
    homepage_url: str | None
    description: str | None
    """What the catalog contains."""
    hosting: Literal["full", "subset", "on_demand"] | str
    """
    How much of the catalog Arcosmos holds. `full`: every row of the release, so a record missing
    here is missing from the catalog. `subset`: part of it (some columns or rows); `tables` says
    which columns. `on_demand`: fetched from the publisher when a request needs it.
    """
    releases: list[CatalogRelease]
    """Every release Arcosmos has loaded, newest first."""
    tables: list[CatalogTable]
    """The tables and columns of the active release; empty when there is none."""


class CatalogRelease(TypedDict):
    """One release of a catalog: a version of its data, loaded as a whole."""

    id: str
    """
    The value `source.release` carries. Catalogs without numbered releases are named by date: the
    day the data was retrieved, or for SIMBAD the date of the newest change the harvest holds. A
    release Arcosmos derives names the releases it was built from.
    """
    status: Literal["active", "superseded", "loading", "failed"] | str
    """
    `active`: the release the API reads now (a catalog has at most one). `superseded`: served
    earlier and replaced by a newer release; values citing it came from that older data. `loading`:
    being loaded, not served yet. `failed`: a load that failed and was never served.
    """
    retrieved_at: str | None
    """
    When the data was retrieved from the publisher. Null for a release Arcosmos derives from other
    catalogs (see `derived_from`).
    """
    published_at: str | None
    """When the publisher released this version; null when it does not say."""
    activated_at: str | None
    """When the API started serving the release; null if it never did."""
    derived_from: list[ReleaseRef]
    """
    For a catalog Arcosmos builds from others, the releases this one was built from. Cite those
    catalogs. Empty for a release retrieved from its publisher.
    """


class ReleaseRef(TypedDict):
    """A release of a catalog. `GET /catalogs/{catalog}` describes it."""

    catalog: str
    release: str


class CatalogTable(TypedDict):
    name: str
    """
    The table's name within the catalog: the publisher's own table name where it has several
    (`pscomppars`, `basic`).
    """
    rows: int | None
    """How many rows the release holds."""
    columns: list[CatalogColumn]
    """The table's columns, in the catalog's order."""


class CatalogColumnLimits(TypedDict):
    """
    The range of values the catalog declares for the column, in its unit. Set only when the catalog
    declares one.
    """

    min: float | None
    max: float | None


class CatalogColumn(TypedDict):
    """A column of a catalog table, documented as the catalog publishes it."""

    name: str
    """The column name, as the catalog publishes it."""
    description: str | None
    """The catalog's description of the column. Null when it publishes none."""
    unit: str | None
    """
    The unit as the catalog writes it (`days`, `mas.yr-1`, `Earth Mass`). Measurements in other
    responses write units one way for every catalog (`d`, `mas/yr`, `M_earth`); the value is the
    same. Null for a dimensionless column or a label.
    """
    ucd: str | None
    """
    The IVOA Unified Content Descriptor the catalog assigns, saying what kind of quantity the column
    holds. Null when it assigns none.
    """
    datatype: str | None
    """
    The type the catalog declares: a Fortran format for VizieR catalogs (`F9.3` is 9 characters with
    3 decimals, `I4` an integer, `A6` text), a VOTable datatype for TAP services (`double`, `int`,
    `char`). Null for a column Arcosmos computes.
    """
    documented: bool
    """
    False when the catalog serves the column but leaves it out of its published schema, so it has no
    description or unit.
    """
    limits: NotRequired[CatalogColumnLimits]
    """
    The range of values the catalog declares for the column, in its unit. Set only when the catalog
    declares one.
    """


class NotFoundErrorBody(TypedDict):
    code: Literal["not_found"]
    message: str


class NotFoundError(TypedDict):
    error: NotFoundErrorBody


class CatalogRowResponse(TypedDict):
    data: CatalogRow
    metadata: CatalogRowMetadata


class CatalogRow(TypedDict):
    """One record of a catalog, exactly as the active release holds it."""

    source: Source
    table: str
    """
    The table's name within the catalog: the publisher's own table name where it has several
    (`pscomppars`, `basic`). `GET /catalogs/{id}` documents its columns in full.
    """
    key_column: str
    """The column the record key matched."""
    columns: list[RowValue]
    """
    Every column of the record, in the catalog's order, empty values included. For a record with
    several rows, its first row.
    """
    rows: NotRequired[list[list[RowValue]]]
    """
    Set for catalogs whose records span several rows: JMDC, where a record is a star with one row
    per published measurement. Every row of the record, in the catalog's order, each written like
    `columns`.
    """


class RowValue(TypedDict):
    """One column of a record, with the unit and description the catalog gives it."""

    name: str
    """The column name, as the catalog publishes it."""
    value: str | float | bool | None
    """
    The value as stored, never converted. Null where the catalog leaves it empty. Integers too large
    for a float64 to hold exactly (64-bit ids) and exact decimals are strings.
    """
    unit: str | None
    """
    The unit as the catalog writes it (`days`, `mas.yr-1`, `Earth Mass`). Measurements in other
    responses write units one way for every catalog (`d`, `mas/yr`, `M_earth`); the value is the
    same. Null for a dimensionless column or a label.
    """
    description: str | None
    """The catalog's description of the column. Null when it publishes none."""


class CatalogRowMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str
    catalogs: list[Catalog]
    """The catalog the record comes from, with its license and citation."""


class CatalogConeResponse(TypedDict):
    data: list[CatalogConeRow]
    metadata: CatalogConeMetadata


class CatalogConeRowSeparation(TypedDict):
    """
    Derived: the great-circle angle from the center to the row's `ra` and `dec`, as published (Gaia
    DR3's are at epoch J2016).
    """

    value: float
    unit: Literal["arcsec"]


class CatalogConeRow(TypedDict):
    """One row of the catalog within the cone."""

    object: ObjectSummary
    separation: CatalogConeRowSeparation
    """
    Derived: the great-circle angle from the center to the row's `ra` and `dec`, as published (Gaia
    DR3's are at epoch J2016).
    """
    source: Source
    values: dict[str, str | float | bool | None]
    """
    Every column of the row, as published, by name: the values `GET /catalogs/{id}/records/{key}`
    gives. `metadata.columns` documents each. 64-bit integers are strings.
    """


class CatalogConeMetadataCenter(TypedDict):
    ra: float
    dec: float
    unit: Literal["deg"]
    frame: Literal["ICRS"]


class CatalogConeMetadataQueryRadius(TypedDict):
    value: float
    unit: Literal["arcsec", "arcmin", "deg"]
    deg: float
    """The radius in degrees."""


class CatalogConeMetadataQueryGMagMin(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["mag"]
    """The unit as given."""
    mag: float
    """The value in mag, the unit it is compared in."""


class CatalogConeMetadataQueryGMagMax(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["mag"]
    """The unit as given."""
    mag: float
    """The value in mag, the unit it is compared in."""


class CatalogConeMetadataQueryParallaxMin(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["mas", "arcsec"]
    """The unit as given."""
    mas: float
    """The value in mas, the unit it is compared in."""


class CatalogConeMetadataQueryParallaxMax(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["mas", "arcsec"]
    """The unit as given."""
    mas: float
    """The value in mas, the unit it is compared in."""


class CatalogConeMetadataQuery(TypedDict):
    radius: CatalogConeMetadataQueryRadius
    g_mag_min: CatalogConeMetadataQueryGMagMin | None
    g_mag_max: CatalogConeMetadataQueryGMagMax | None
    parallax_min: CatalogConeMetadataQueryParallaxMin | None
    parallax_max: CatalogConeMetadataQueryParallaxMax | None
    parallax_over_error_min: float | None


class CatalogConeMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str
    center: CatalogConeMetadataCenter
    query: CatalogConeMetadataQuery
    columns: list[CatalogConeColumn]
    """The columns of `values`, in the catalog's order."""
    page: CatalogConePage
    catalogs: list[Catalog]
    """The catalog searched, and those that name the objects its rows link to."""


class CatalogConeColumn(TypedDict):
    name: str
    unit: str | None
    description: str | None


class CatalogConePage(TypedDict):
    limit: int
    next_cursor: str | None
    """
    Pass as `cursor` for the next page. Null once the cone has no more rows; a page with fewer rows
    than `limit`, even none, can still have one.
    """


class ExoplanetSearchResponse(TypedDict):
    data: list[Exoplanet]
    metadata: ExoplanetSearchMetadata


class ExoplanetHost(TypedDict):
    """The star (or other object) the planet orbits."""

    name: str | None
    """The host's name in the archive (`hostname`)."""
    object: ObjectSummary | None
    """
    The Arcosmos object the planet orbits (its `orbits` relation, which identity sync builds from
    the archive's host name). Null when no host is linked.
    """


class Exoplanet(TypedDict):
    """A planet found by the search. `source` is the archive row it was read from."""

    name: str
    """The planet's name in the NASA Exoplanet Archive (`pl_name`), which `sort=name` orders by."""
    object: ObjectSummary | None
    """
    The planet's Arcosmos object, whose `canonical_name` may differ from the archive's name. Request
    it from `/objects/{identifier}` by id for its identifiers and every catalog's data. Null only
    while identity sync has not linked this row yet.
    """
    host: ExoplanetHost
    """The star (or other object) the planet orbits."""
    system_distance: Measurement | None
    """
    The system's distance from the Sun (`sy_dist`), as the archive publishes it in this planet's
    row: the value `distance_min`, `distance_max` and `sort=distance` use. Null when the archive has
    none.
    """
    host_distance: DerivedValue | None
    """
    Derived: the host's distance from the Sun in parsecs, with its method and the measurement it
    came from: the value `host_distance_min`, `host_distance_max` and `sort=host_distance` use. It
    is the one `GET /objects/{identifier}` gives the host in `derived` (see the Object schema's
    `derived`), except that Gaia DR4's parallaxes aren't read: where `inputs` name neither `simbad`
    nor `literature`, or this is null, that route may give a distance from one. It can differ from
    `system_distance`, which is as the archive publishes it. Null when no catalog gives the host a
    usable parallax or a distance, or no host is linked.
    """
    measurements: list[Measurement]
    """
    Every value the archive publishes for the planet, as `GET /objects/{identifier}` returns them:
    orbit, radius, mass (`minimum_mass` when it is M sin i), equilibrium temperature, insolation,
    and discovery. A value the archive calculated rather than took from a paper has the reference
    "Calculated Value".
    """
    source: Source


class ExoplanetSearchMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str
    query: ExoplanetQuery
    page: Page
    catalogs: list[Catalog]


class ExoplanetQueryDistanceMin(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["pc", "ly"]
    """The unit as given."""
    pc: float
    """The value in pc, the unit it is compared in."""


class ExoplanetQueryDistanceMax(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["pc", "ly"]
    """The unit as given."""
    pc: float
    """The value in pc, the unit it is compared in."""


class ExoplanetQueryHostDistanceMin(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["pc", "ly"]
    """The unit as given."""
    pc: float
    """The value in pc, the unit it is compared in."""


class ExoplanetQueryHostDistanceMax(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["pc", "ly"]
    """The unit as given."""
    pc: float
    """The value in pc, the unit it is compared in."""


class ExoplanetQueryRadiusMin(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["R_earth", "R_jup"]
    """The unit as given."""
    R_earth: float
    """The value in R_earth, the unit it is compared in."""


class ExoplanetQueryRadiusMax(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["R_earth", "R_jup"]
    """The unit as given."""
    R_earth: float
    """The value in R_earth, the unit it is compared in."""


class ExoplanetQueryMassMin(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["M_earth", "M_jup"]
    """The unit as given."""
    M_earth: float
    """The value in M_earth, the unit it is compared in."""


class ExoplanetQueryMassMax(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["M_earth", "M_jup"]
    """The unit as given."""
    M_earth: float
    """The value in M_earth, the unit it is compared in."""


class ExoplanetQueryOrbitalPeriodMin(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["d", "h", "yr"]
    """The unit as given."""
    d: float
    """The value in d, the unit it is compared in."""


class ExoplanetQueryOrbitalPeriodMax(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["d", "h", "yr"]
    """The unit as given."""
    d: float
    """The value in d, the unit it is compared in."""


class ExoplanetQueryEquilibriumTemperatureMin(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["K"]
    """The unit as given."""
    K: float
    """The value in K, the unit it is compared in."""


class ExoplanetQueryEquilibriumTemperatureMax(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["K"]
    """The unit as given."""
    K: float
    """The value in K, the unit it is compared in."""


class ExoplanetQueryInsolationFluxMin(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["S_earth"]
    """The unit as given."""
    S_earth: float
    """The value in S_earth, the unit it is compared in."""


class ExoplanetQueryInsolationFluxMax(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["S_earth"]
    """The unit as given."""
    S_earth: float
    """The value in S_earth, the unit it is compared in."""


class ExoplanetQuery(TypedDict):
    """
    The search as applied: every parameter, null when not given, defaults filled in. A physical
    bound is echoed as given and in the unit it is compared in, under that unit's name: `{ "value":
    50, "unit": "ly", "pc": 15.33 }`.
    """

    distance_min: ExoplanetQueryDistanceMin | None
    distance_max: ExoplanetQueryDistanceMax | None
    host_distance_min: ExoplanetQueryHostDistanceMin | None
    host_distance_max: ExoplanetQueryHostDistanceMax | None
    radius_min: ExoplanetQueryRadiusMin | None
    radius_max: ExoplanetQueryRadiusMax | None
    mass_min: ExoplanetQueryMassMin | None
    mass_max: ExoplanetQueryMassMax | None
    mass_basis: list[Literal["mass", "msini", "mass_radius_relation"]] | None
    orbital_period_min: ExoplanetQueryOrbitalPeriodMin | None
    orbital_period_max: ExoplanetQueryOrbitalPeriodMax | None
    equilibrium_temperature_min: ExoplanetQueryEquilibriumTemperatureMin | None
    equilibrium_temperature_max: ExoplanetQueryEquilibriumTemperatureMax | None
    insolation_flux_min: ExoplanetQueryInsolationFluxMin | None
    insolation_flux_max: ExoplanetQueryInsolationFluxMax | None
    discovery_method: list[Literal["transit", "radial_velocity", "microlensing", "imaging", "transit_timing_variations", "eclipse_timing_variations", "orbital_brightness_modulation", "pulsar_timing", "astrometry", "pulsation_timing_variations", "disk_kinematics"]] | None
    discovery_year_min: int | None
    discovery_year_max: int | None
    calculated: Literal["include", "exclude"]
    sort: Literal["distance", "name", "radius", "mass", "orbital_period", "equilibrium_temperature", "insolation_flux", "discovery_year", "host_distance"]
    order: Literal["asc", "desc"]


class ExoplanetCandidateSearchResponse(TypedDict):
    data: list[ExoplanetCandidate]
    metadata: ExoplanetCandidateSearchMetadata


class ExoplanetCandidateGaiaSource(TypedDict):
    """The candidate's source in Gaia DR4."""

    designation: str
    dr3_designation: str | None
    """
    The source's probable Gaia DR3 counterpart, as `GET /objects/{identifier}` links the two: ESA's
    cross-match (`dr3_source_id`), else the DR3 source of the same number where, moved to DR4's
    epoch, it lies within 1" of this source and their G magnitudes are within 1. Null when there is
    neither.
    """
    dr3_matched_by: Literal["dr3_neighbourhood", "same_source_id_and_position"] | str | None
    """
    How `dr3_designation` was found: `dr3_neighbourhood`, ESA's cross-match;
    `same_source_id_and_position`, the same number confirmed by position and brightness. Null when
    `dr3_designation` is.
    """
    position: Position | None
    measurements: list[Measurement]
    """
    The source's Gaia DR4 values as `GET /objects/{identifier}` gives them: parallax, the parallax
    zero-point, magnitudes, RUWE and class probabilities. ESA leaves gaia_source's parallax empty
    for some orbital solutions; the solution's own parallax is in `solutions`.
    """


class ExoplanetCandidate(TypedDict):
    """
    One of Gaia DR4's exoplanet candidates: a companion Gaia found by its star's motion, a transit
    or a radial velocity, with the solutions it rests on. A candidate, not a confirmed planet: it is
    never an object of its own, nor listed by `GET /exoplanets` or `GET
    /objects/{identifier}/planets`. `source` is its row of the list.
    """

    id: str
    """ESA's candidate id (`gaia_candidate_id`)."""
    method: Literal["astrometry", "transit", "radial_velocity"] | str
    """
    How Gaia found it, from the id's prefix: `astrometry` (Gaia-ASOI), `transit` (Gaia-TROI) or
    `radial_velocity` (Gaia-RVOI).
    """
    confirmed_as: str | None
    """The name the planet was confirmed under (`gaia_confirmed_id`), as published."""
    known_system: str | None
    """The known system the source belongs to (`known_system`), as published."""
    selected_by: list[str]
    """
    The criteria that selected it (`origin`, split at semicolons), as ESA writes them: such as
    `ExoProba`, `LowmassProba`, `PDark`, `M2Upper`, `KnownOrbit`, `Gaia DR3`, `Gaia DR4`.
    """
    solution_types: list[str]
    """
    The solution types it rests on (`solution_type`, split at semicolons). A type starting `DR3` is
    a Gaia DR3 solution, which Arcosmos doesn't host.
    """
    flags: list[str]
    """
    The words of ESA's `comments` that aren't candidate ids, as published: the kind of false
    positive a candidate was discarded as (`REJECTED`, `SPURIOUS`, `SB1`, `SB2`, `DIB`, `SIB`, ...),
    or `REVIEW`. Empty for a candidate ESA raised no doubt about.
    """
    related_candidates: list[str]
    """Other candidates ESA's `comments` names: the same source's candidate by another method."""
    comments: str | None
    """ESA's `comments`, as published."""
    host: ObjectSummary | None
    """
    The object the candidate's source is, as `GET /objects/{identifier}` resolves its Gaia DR4
    designation: the stored object its Gaia DR3 counterpart names, else the DR4 source as an object
    of its own.
    """
    gaia_source: ExoplanetCandidateGaiaSource
    """The candidate's source in Gaia DR4."""
    parallax: Measurement | None
    """
    The parallax `distance_max` and `sort=distance` use, as published, with no zero-point
    correction: gaia_source's, else that of the first solution in `solution_types` that has one
    (`basis` names its type, and `source` its record). ESA leaves gaia_source's parallax empty for
    many sources with an orbital solution. Null when neither has one.
    """
    solutions: list[ExoplanetCandidateSolution]
    """Gaia DR4's orbital and transit solutions for the source, in table order."""
    masses: list[ExoplanetCandidateMasses]
    validation: list[ExoplanetCandidateValidation]
    source: Source


class ExoplanetCandidateSolution(TypedDict):
    """
    One Gaia DR4 solution for the candidate's source. `source.record` is the record of every row the
    table has for the source, which `GET /catalogs/{id}/records/{key}` gives with all of its
    columns.
    """

    table: Literal["nss_two_body_orbit", "nss_two_body_orbit_supp", "nss_multiple_orbits", "nss_multiple_orbits_supp", "vari_planetary_transit"] | str
    """The Gaia DR4 table the solution is a row of."""
    solution_type: str | None
    """
    The solution's type as ESA writes it (`Orbital`, `OrbitalAlternative`, `SB1`, ...); null for a
    transit.
    """
    measurements: list[Measurement]
    """
    The solution's values as published, each with its error: the orbit's period, eccentricity,
    inclination, argument of periastron, longitude of the ascending node, the photocentre's
    semi-major axis (an angle, in mas), the primary's radial-velocity semi-amplitude, and the
    solution's own parallax; a second orbit's with `basis` saying so; or a transit's period and
    duration.
    """
    source: Source


class ExoplanetCandidateMasses(TypedDict):
    """One row of Gaia DR4's nss_masses for the candidate's source."""

    combination_method: str | None
    """
    Which solutions the masses were derived from, as ESA writes it (`ORBITAL_M1`, `SB1_M1`, ...).
    """
    measurements: list[Measurement]
    """
    The companion's `mass` (m2) with its 16th and 84th percentiles; where ESA gives no single mass,
    a lower and an upper limit (`m2_lower`, `m2_upper`), each noted with what it is; the primary's
    `host_mass` (m1); and ESA's probabilities that the companion is less massive than 20 and 80
    Jupiter masses. Each note carries ESA's warning flags.
    """
    source: Source


class ExoplanetCandidateValidation(TypedDict):
    """
    ESA's validation of an orbital solution (the nss_orbital_alternative_validation_criteria
    tables). Fields the table lacks are null.
    """

    table: Literal["nss_orbital_alternative_validation_criteria_k1_a0", "nss_orbital_alternative_validation_criteria_k1_a23", "nss_orbital_alternative_validation_criteria_k2_a0"] | str
    solution_type: str | None
    strict_sample: bool | None
    """Whether ESA puts the solution in its strict sample."""
    gold_sample: bool | None
    """Whether ESA puts the solution in its gold sample."""
    tier: str | None
    """The companion mass range (by its dark-companion mass) ESA's mixture model places it in."""
    white_dwarf_candidate: bool | None
    """Whether ESA finds the companion may be a white dwarf."""
    measurements: list[Measurement]
    """
    The companion's dark-inversion `mass` (m2_dark, in Jupiter masses), where the table has one.
    """
    source: Source


class ExoplanetCandidateSearchMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str
    query: ExoplanetCandidateQuery
    page: Page
    catalogs: list[Catalog]


class ExoplanetCandidateQueryDistanceMax(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["pc", "ly"]
    """The unit as given."""
    pc: float
    """The value in pc, the unit it is compared in."""


class ExoplanetCandidateQuery(TypedDict):
    """The search as applied: every parameter, null when not given, defaults filled in."""

    method: list[Literal["astrometry", "transit", "radial_velocity"]] | None
    flagged: Literal["include", "exclude"]
    confirmed: Literal["include", "exclude", "only"]
    distance_max: ExoplanetCandidateQueryDistanceMax | None
    sort: Literal["id", "distance"]
    order: Literal["asc", "desc"]


class ExoplanetCandidateResponse(TypedDict):
    data: ExoplanetCandidate
    metadata: ExoplanetCandidateMetadata


class ExoplanetCandidateMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str
    catalogs: list[Catalog]


class ObjectExoplanetCandidatesResponse(TypedDict):
    data: list[ExoplanetCandidate]
    metadata: ObjectExoplanetCandidatesMetadata


class ObjectExoplanetCandidatesMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str
    resolution: Resolution
    target: ObjectSummary
    catalogs: list[Catalog]


class ClassificationsResponse(TypedDict):
    data: list[Classification]
    metadata: ClassificationsMetadata


class Classification(TypedDict):
    """
    One type SIMBAD assigns the object, from one origin. `source.record` is the SIMBAD object (oid)
    it is assigned to.
    """

    otype: str
    """
    SIMBAD's code for the type, as published, less the trailing spaces a handful of its rows carry
    (`*  `).
    """
    definition: SimbadType | None
    """
    The type as SIMBAD's vocabulary defines it, with its place in the hierarchy and the canonical
    type it maps to. Null for the few codes SIMBAD uses but its vocabulary doesn't define (`C?*`,
    `---`; about 7,000 of its 51 million classifications).
    """
    main: bool
    """
    Whether this is SIMBAD's main type for the SIMBAD object `source.record` (see
    `metadata.current_types.simbad_main`). The main type is nearly always among an object's
    classifications, and is marked on each origin it appears with.
    """
    origin: ClassificationOrigin
    source: Source


class SimbadType(TypedDict):
    """One of SIMBAD's object types, from its type vocabulary (SIMBAD's `otypedef` table)."""

    otype: str
    """SIMBAD's code for the type."""
    label: str
    """SIMBAD's short name for the type."""
    description: str
    """What the type is, in SIMBAD's words."""
    comment: str | None
    """SIMBAD's note on the type, such as what it includes. Null when it gives none."""
    candidate: bool
    """
    Whether the type means "possibly X" rather than X (`WR?`, `Pl?`). Each candidate type stands for
    one confirmed type, `candidate_for`.
    """
    candidate_for: str | None
    """For a candidate type, the code of the type it is a candidate for. Null for other types."""
    path: list[str]
    """
    The type's place in SIMBAD's hierarchy: the codes from the most general type down to this one,
    as SIMBAD publishes it (`* > Ma* > sg* > s*b > WR*`, split). A candidate type shares the path of
    the type it is a candidate for, so its last code is `candidate_for`. Empty for the two types
    SIMBAD leaves out of its hierarchy, `?` (unknown) and `var` (variable).
    """
    canonical_type: Literal["star", "brown_dwarf", "multiple_star", "planet", "star_cluster", "stellar_association", "nebula", "galaxy", "galaxy_group", "galaxy_cluster", "black_hole", "transient"] | str | None
    """
    The Arcosmos canonical type this SIMBAD type maps to, as `object_type` gives it; `GET /types`
    lists the canonical types and what maps to each. Null for candidate types and for types that say
    how an object was detected rather than what it is (radio, infrared or X-ray source, ...). An
    object whose main type is a candidate can still be typed, by what its confirmed types share with
    it (see `GET /types`).
    """


class ClassificationOriginIdentifier(TypedDict):
    identifier: str
    """
    The identifier as `GET /objects/{identifier}` lists it: padding collapsed and SIMBAD's class
    markers (`NAME`, `V*`, `*`) dropped.
    """
    published: str
    """The identifier as the origin text writes it."""
    namespace: str
    """
    The kind of identifier, as `GET /objects/{identifier}` names it: `name`, `variable_star`,
    `bayer_flamsteed`, `gaia_dr3`, or otherwise the catalog acronym, lowercased (`2mass`, `iras`).
    """


class ClassificationOrigin(TypedDict):
    """Where SIMBAD says a type came from: its text as published, and the same parsed."""

    published: str | None
    """
    SIMBAD's text for where the type came from, exactly as published. Null when SIMBAD gives none.
    """
    kind: Literal["identifier", "reference", "basic_data", "unstated", "other"] | str
    """
    Which of SIMBAD's forms the text takes, and so which fields are set:

    - `identifier`: `from id X`, the type comes with one of the object's identifiers, `X` (for
      example, an IRAS designation goes with an infrared source). Some add ` ; bibcode=B`, a paper,
      given in `reference`.
    - `reference`: `from bibcode ; bibcode=B`, the type comes from the paper `B`.
    - `basic_data`: `from basic data`, SIMBAD attributes the type to its basic data for the object
      rather than to an identifier or a paper.
    - `unstated`: SIMBAD gives no origin.
    - `other`: text in none of these forms (about 0.05% of SIMBAD's, such as `from DR1 id Gaia
      ...`). Read `published`; a bibcode at its end is still given in `reference`.
    """
    identifier: ClassificationOriginIdentifier | None
    """The identifier the type came with. Set only when `kind` is `identifier`."""
    reference: Reference | None
    """The paper SIMBAD cites for the type (its `bibcode=`). Null when the text names none."""


class ClassificationsMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str
    resolution: Resolution
    target: ObjectSummary
    catalogs: list[Catalog]
    current_types: CurrentTypes


class CurrentTypesCanonical(TypedDict):
    """Arcosmos's type for the object."""

    type: Literal["star", "brown_dwarf", "multiple_star", "planet", "star_cluster", "stellar_association", "nebula", "galaxy", "galaxy_group", "galaxy_cluster", "black_hole", "transient"] | str | None
    """
    The object's canonical type, as `target.object_type` and `GET /objects/{identifier}` give it.
    Null when no source gives it a type Arcosmos maps: a SIMBAD candidate main type such as `Pl?`
    maps to none, unless one of the object's confirmed SIMBAD types maps to what it is a candidate
    for.
    """
    source: Source | None
    """
    The catalog that set it, and that catalog's active release. Null with the type. When it is
    `simbad`, the type is derived from SIMBAD's main type: the first `simbad_main` entry's
    `canonical_type`, or for a candidate main type, the canonical type of what it is a candidate for
    (`candidate_for`), which one of the object's confirmed types shares (`GET /types` explains).
    """


class CurrentTypesSimbadMainItem(TypedDict):
    otype: str | None
    """SIMBAD's code for the main type. Null when SIMBAD gives the object none."""
    definition: SimbadType | None
    """
    The main type as SIMBAD's vocabulary defines it. Null when `otype` is null or not defined there.
    """
    source: Source


class CurrentTypes(TypedDict):
    """The types the object carries now, for context."""

    canonical: CurrentTypesCanonical
    """Arcosmos's type for the object."""
    simbad_main: list[CurrentTypesSimbadMainItem]
    """
    SIMBAD's main type for the object (its `basic.otype`), one per SIMBAD record: one entry, or none
    when SIMBAD doesn't list the object. Should Arcosmos find two of SIMBAD's objects to be one,
    each record's main type is listed, most confident match first.
    """


class TypesResponseData(TypedDict):
    canonical_types: list[CanonicalType]
    """Arcosmos's canonical types."""
    simbad_types: list[SimbadType]
    """
    SIMBAD's types, in hierarchy order: each type is followed by its candidate type, then by the
    types below it, siblings by code (in byte order, so upper case first). `?` (unknown) comes first
    and `var` (variable) last, as SIMBAD leaves both out of its hierarchy.
    """


class TypesResponse(TypedDict):
    data: TypesResponseData
    metadata: TypesMetadata


class CanonicalType(TypedDict):
    """One of Arcosmos's canonical object types."""

    type: Literal["star", "brown_dwarf", "multiple_star", "planet", "star_cluster", "stellar_association", "nebula", "galaxy", "galaxy_group", "galaxy_cluster", "black_hole", "transient"] | str
    """The value `object_type` takes."""
    description: str
    """What the type covers, and where Arcosmos takes it from."""
    simbad_types: list[str]
    """The codes of the SIMBAD types that map to it, in `simbad_types` order."""


class TypesMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str
    catalogs: list[Catalog]


class TypeResponse(TypedDict):
    data: SimbadTypeDetail
    metadata: TypeMetadata


class SimbadTypeDetail(TypedDict):
    """A SIMBAD object type, with its neighbours in SIMBAD's hierarchy named."""

    otype: str
    """SIMBAD's code for the type."""
    label: str
    """SIMBAD's short name for the type."""
    description: str
    """What the type is, in SIMBAD's words."""
    comment: str | None
    """SIMBAD's note on the type, such as what it includes. Null when it gives none."""
    candidate: bool
    """
    Whether the type means "possibly X" rather than X (`WR?`, `Pl?`). Each candidate type stands for
    one confirmed type, `candidate_for`.
    """
    candidate_for: str | None
    """For a candidate type, the code of the type it is a candidate for. Null for other types."""
    path: list[str]
    """
    The type's place in SIMBAD's hierarchy: the codes from the most general type down to this one,
    as SIMBAD publishes it (`* > Ma* > sg* > s*b > WR*`, split). A candidate type shares the path of
    the type it is a candidate for, so its last code is `candidate_for`. Empty for the two types
    SIMBAD leaves out of its hierarchy, `?` (unknown) and `var` (variable).
    """
    canonical_type: Literal["star", "brown_dwarf", "multiple_star", "planet", "star_cluster", "stellar_association", "nebula", "galaxy", "galaxy_group", "galaxy_cluster", "black_hole", "transient"] | str | None
    """
    The Arcosmos canonical type this SIMBAD type maps to, as `object_type` gives it; `GET /types`
    lists the canonical types and what maps to each. Null for candidate types and for types that say
    how an object was detected rather than what it is (radio, infrared or X-ray source, ...). An
    object whose main type is a candidate can still be typed, by what its confirmed types share with
    it (see `GET /types`).
    """
    ancestors: list[SimbadTypeRef]
    """
    The types above it in SIMBAD's hierarchy, most general first: `path` without its last code,
    named.
    """
    subtypes: list[SimbadTypeRef]
    """The confirmed types directly below it in SIMBAD's hierarchy. Empty for a candidate type."""
    candidate_types: list[SimbadTypeRef]
    """The candidate types for it (`WR?` for `WR*`). Empty for a candidate type."""


class SimbadTypeRef(TypedDict):
    """A SIMBAD object type, named. `GET /types/{otype}` describes it in full."""

    otype: str
    """SIMBAD's code for the type."""
    label: str
    """SIMBAD's short name for the type."""
    description: str
    """What the type is, in SIMBAD's words."""


class TypeMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str
    catalogs: list[Catalog]


class StarSearchResponse(TypedDict):
    data: list[Star]
    metadata: StarSearchMetadata


class StarObject(TypedDict):
    """The Arcosmos object for the star, when one is known. Request it from /objects by id."""

    id: str
    canonical_name: str
    object_type: str | None
    matched_by: Literal["catalog_record", "shared_gaia_dr3"] | str
    """
    `catalog_record`: identity sync linked this catalog record to the object. `shared_gaia_dr3`:
    SIMBAD lists the star's Gaia DR3 source for the object.
    """


class StarDesignations(TypedDict):
    cns5: int | None
    gj: str | None
    """Gliese-Jahreiss number, from CNS5."""
    component: str | None
    """Component of a multiple system, from CNS5."""
    hip: int | None
    gaia_dr3: str | None
    """Gaia DR3 source_id, as a string (it exceeds 2^53)."""


class Star(TypedDict):
    """
    A star in the nearby-stars table. `distance_from_sun` is derived from the parallax (see
    Distance), and `photometry` holds Gaia magnitudes as published plus values derived from them.
    `source` is the catalog row every published value here was read from.
    """

    object: StarObject | None
    designations: StarDesignations
    position: StarPosition | None
    """As published. Null for the Sun."""
    parallax: Parallax | None
    """As published. Null for the Sun."""
    distance_from_sun: Distance
    planet_count: int
    """
    How many planets the NASA Exoplanet Archive lists for the star (so 0 for the Sun, whose planets
    come from the Solar System compilation). `/objects/{id}/planets` lists them, the Sun's too.
    """
    photometry: StarPhotometry
    source: Source


class StarSearchMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str
    query: StarQuery
    page: Page
    catalogs: list[Catalog]


class StarQueryDistanceMin(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["pc", "ly"]
    """The unit as given."""
    pc: float
    """The value in pc, the unit it is compared in."""


class StarQueryDistanceMax(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["pc", "ly"]
    """The unit as given."""
    pc: float
    """The value in pc, the unit it is compared in."""


class StarQueryGMagMin(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["mag"]
    """The unit as given."""
    mag: float
    """The value in mag, the unit it is compared in."""


class StarQueryGMagMax(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["mag"]
    """The unit as given."""
    mag: float
    """The value in mag, the unit it is compared in."""


class StarQueryAbsoluteGMagMin(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["mag"]
    """The unit as given."""
    mag: float
    """The value in mag, the unit it is compared in."""


class StarQueryAbsoluteGMagMax(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["mag"]
    """The unit as given."""
    mag: float
    """The value in mag, the unit it is compared in."""


class StarQueryBpRpMin(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["mag"]
    """The unit as given."""
    mag: float
    """The value in mag, the unit it is compared in."""


class StarQueryBpRpMax(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["mag"]
    """The unit as given."""
    mag: float
    """The value in mag, the unit it is compared in."""


class StarQuery(TypedDict):
    """
    The search as applied: every parameter, null when not given, defaults filled in. A bound is
    echoed as given and in the unit it is compared in, under that unit's name: `{ "value": 50,
    "unit": "ly", "pc": 15.33 }`, `{ "value": -1, "unit": "mag", "mag": -1 }`.
    """

    distance_min: StarQueryDistanceMin | None
    distance_max: StarQueryDistanceMax | None
    g_mag_min: StarQueryGMagMin | None
    g_mag_max: StarQueryGMagMax | None
    absolute_g_mag_min: StarQueryAbsoluteGMagMin | None
    absolute_g_mag_max: StarQueryAbsoluteGMagMax | None
    bp_rp_min: StarQueryBpRpMin | None
    bp_rp_max: StarQueryBpRpMax | None
    parallax_over_error_min: float | None
    has_planets: bool
    """Whether only stars with known planets were returned."""
    sort: Literal["distance", "g_mag", "absolute_g_mag", "bp_rp"]
    order: Literal["asc", "desc"]


class BrightStarsResponse(TypedDict):
    data: list[BrightStar]
    metadata: BrightStarsMetadata


class BrightStarNearbyStar(TypedDict):
    catalog: Literal["cns5", "gcns"] | str
    record: str
    """The CNS5 number, or the Gaia source id."""


class BrightStarPhotometryVMag(TypedDict):
    """
    A magnitude as a catalog publishes it, never converted. The star's `source` names the catalog
    and record.
    """

    value: float
    unit: Literal["mag"]
    uncertainty: SymmetricUncertainty | None
    """
    The one-sigma error as the catalog publishes it; null when it publishes none, or when the
    nearby-stars table does not carry it (see the field).
    """
    reference: NotRequired[Reference]
    source: Source


class BrightStarPhotometry(TypedDict):
    hp_mag: Magnitude
    b_v: Magnitude | None
    """
    The color B-V, as published. Null for the 1,143 stars the catalog has no color for (it writes
    zeros there). `uncertainty` is null where the catalog gives an error of zero.
    """
    v_i: Magnitude | None
    """
    The color V-I, as published; the catalog gives no error for it. For many red and variable stars
    Hipparcos derived it from other colors rather than measured it.
    """
    v_mag: BrightStarPhotometryVMag | None
    """
    SIMBAD's Johnson V, as published: what `gaia_estimate.g_mag` is computed from where its `from`
    is `v`. Given so far only for a star whose Hp is saturated (brighter than Hp 0), and null for
    the rest, though more may have it later; null too where SIMBAD has no V. `source` names the
    SIMBAD object.
    """
    gaia_estimate: GaiaEstimate | None
    """Null without a color a relation holds for."""


class BrightStar(TypedDict):
    """
    A Hipparcos star. Its position, parallax, Hp and colors are as the catalog publishes them;
    `distance_from_sun` and `photometry.gaia_estimate` are derived, the distance from the best
    measurement any catalog gives, as for the star's object.
    """

    object: ObjectSummary | None
    """
    The Arcosmos object with this HIP number, once identity sync has linked one. Request it from
    /objects by id.
    """
    hip: int
    """The Hipparcos number."""
    nearby_star: BrightStarNearbyStar | None
    """
    The same star's row in the nearby-stars table (`GET /stars`), as that table's `source` names it,
    when it is within about 100 pc and listed there. Null otherwise: farther away, or too bright for
    the catalogs that table is built from.
    """
    position: StarPosition
    parallax: Parallax
    distance_from_sun: DerivedValue | None
    """
    Derived: the star's distance from the Sun in parsecs, the one `GET /objects/{identifier}` gives
    its `object` in `derived`, with its method and the measurement it came from (see the Object
    schema's `derived`). So it comes from the literature compilation's distance or parallax where
    that gives one, else SIMBAD's parallax, else the most precise other one, Gaia DR4's included,
    and Hipparcos's own `parallax` above only where nothing comes before it. A star with no `object`
    takes `1000 / parallax` from its Hipparcos parallax. Each parallax must be at least 5 times its
    error: null where none is, and no distance is published.
    """
    photometry: BrightStarPhotometry
    source: Source


GaiaEstimateGMag = TypedDict(
    "GaiaEstimateGMag",
    {
        "value": "float",
        "unit": "Literal[\"mag\"]",
        # One sigma, propagated to first order from the published errors of the inputs. Null [...]
        "uncertainty": "SymmetricUncertainty | None",
        # What G was computed from: `hp_mag` and G - Hp from `b_v` or from `v_i`, whichever [...]
        "from": "Literal[\"b_v\", \"v_i\", \"v\"] | str",
    },
)
"""
Derived: Gaia G, as `hp_mag` plus G - Hp from the color named in `from`. From B-V: `-0.02392 -
0.4069 (B-V) + 0.04569 (B-V)^2 - 0.0452 (B-V)^3`, scatter 0.02417 mag, for `-0.25 < B-V < 1.9`; its
one sigma also carries the error of B-V through the slope, so it needs a published error. From V-I:
`0.01546 - 0.4308 (V-I) - 0.01872 (V-I)^2`, scatter 0.08191 mag, for `-0.25 < V-I < 5`; V-I has no
published error, so its one sigma is the scatter alone. Hp's error is added to either.

A star brighter than Hp 0 (Sirius and Canopus) takes `v_mag` plus G - V from B-V instead, and `from`
is `v`: Hipparcos's detector counted too few of such a star's photons, so Sirius's Hp is about 0.37
mag too faint (Bohlin 2014, bibcode 2014AJ....147..127B). G - V is `-0.04749 - 0.0124 (B-V) - 0.2901
(B-V)^2 + 0.02008 (B-V)^3`, scatter 0.04772 mag, for `-0.4 < B-V < 3.3`, and its one sigma also
carries B-V's error through the slope and V's where SIMBAD gives one. Without a V, or a B-V with an
error, such a star keeps the estimate from its Hp.
"""


class GaiaEstimate(TypedDict):
    """
    What Gaia would have measured, estimated from Hipparcos photometry: not Gaia measurements. The
    relations are Gaia EDR3's own fits between the two catalogues (Riello et al. 2021, A&A 649, A3,
    Table C.2, bibcode 2021A&A...649A...3R), each used only inside the color range it was fitted in
    (Table C.1). They describe ordinary stars and M giants; a heavily reddened or peculiar star can
    lie further off than the stated uncertainty. Use them to place a star beside Gaia photometry, as
    on a color-magnitude diagram, not as measurements.
    """

    g_mag: GaiaEstimateGMag
    """
    Derived: Gaia G, as `hp_mag` plus G - Hp from the color named in `from`. From B-V: `-0.02392 -
    0.4069 (B-V) + 0.04569 (B-V)^2 - 0.0452 (B-V)^3`, scatter 0.02417 mag, for `-0.25 < B-V < 1.9`;
    its one sigma also carries the error of B-V through the slope, so it needs a published error.
    From V-I: `0.01546 - 0.4308 (V-I) - 0.01872 (V-I)^2`, scatter 0.08191 mag, for `-0.25 < V-I <
    5`; V-I has no published error, so its one sigma is the scatter alone. Hp's error is added to
    either.

    A star brighter than Hp 0 (Sirius and Canopus) takes `v_mag` plus G - V from B-V instead, and
    `from` is `v`: Hipparcos's detector counted too few of such a star's photons, so Sirius's Hp is
    about 0.37 mag too faint (Bohlin 2014, bibcode 2014AJ....147..127B). G - V is `-0.04749 - 0.0124
    (B-V) - 0.2901 (B-V)^2 + 0.02008 (B-V)^3`, scatter 0.04772 mag, for `-0.4 < B-V < 3.3`, and its
    one sigma also carries B-V's error through the slope and V's where SIMBAD gives one. Without a
    V, or a B-V with an error, such a star keeps the estimate from its Hp.
    """
    bp_rp: DerivedMagnitude | None
    """
    Derived: Gaia BP - RP from V-I, `-0.01612 + 1.274 (V-I) - 0.08143 (V-I)^2`, for `-0.5 < V-I <
    3.5`. Its one sigma is the fit's scatter, 0.082 mag. Null outside that range.
    """
    absolute_g_mag: AbsoluteMagnitude | None
    """
    Derived: `g_mag - 5 log10(d / 10 pc)` at the star's `distance_from_sun`, with one sigma
    `sqrt(sigma_G^2 + (5 / ln(10) * sigma_d / d)^2)`. Its `parallax_uncertainty` is the distance's
    share, `5 / ln(10) * sigma_d / d`, which for a distance from a parallax is `5 / ln(10) *
    sigma_parallax / parallax`. Null where the star has no `distance_from_sun`. No extinction
    correction.
    """


class BrightStarsMetadataQueryHpMagMax(TypedDict):
    value: float
    """The value as given."""
    unit: Literal["mag"]
    """The unit as given."""
    mag: float
    """The value in mag, the unit it is compared in."""


class BrightStarsMetadataQuery(TypedDict):
    hp_mag_max: BrightStarsMetadataQueryHpMagMax | None


class BrightStarsMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str
    query: BrightStarsMetadataQuery
    page: Page
    catalogs: list[Catalog]


class NamesResponse(TypedDict):
    data: list[NameCompletion]
    metadata: NamesMetadata


class NameCompletion(TypedDict):
    """A name that completes, or resembles, what was typed."""

    name: str
    """The name that matched what was typed."""
    match: Literal["prefix", "word", "similar", "resolved"] | str
    """
    How: `prefix`, the name starts with the query (spaces and punctuation aside); `word`, one of its
    words does ("cent" in Proxima Centauri); `similar`, it looks like the query (a typo), offered
    only when no name starts with it and the query resolves to nothing; `resolved`, the whole query
    names this object as `GET /objects/{identifier}` would resolve it, though no name here completes
    it (a designation such as `HD 206936`), and `name` is the identifier it matched.
    """
    object: ObjectSummary
    query: str
    """
    What to request the object by, from `GET /objects/{identifier}` or any other route: `name` when
    it resolves to this object, else the object's id, for a name another object answers to first.
    """
    citations: int | None
    """
    How many publications SIMBAD lists for the object, by which names of the same kind are ordered.
    Null without a SIMBAD record.
    """


class NamesMetadataQuery(TypedDict):
    q: str
    limit: int


class NamesMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str
    query: NamesMetadataQuery
    catalogs: list[Catalog]


class MatchResponse(TypedDict):
    data: list[MatchEntry]
    """One entry per position sent, in the same order."""
    metadata: MatchMetadata


class MatchedPosition(TypedDict):
    query: MatchQuery
    status: Literal["matched"]
    total: int
    """How many objects lie within the radius, `limit` or not."""
    matches: list[PositionMatch]
    """The nearest of them, nearest first."""


class MatchQuery(TypedDict):
    """The position as sent."""

    ra: float
    dec: float
    epoch: float
    """The epoch used: as sent, or 2000."""


class PositionMatchSeparation(TypedDict):
    """
    Derived: the great-circle angle from the position sent to the object, at the position's epoch:
    from `moved` when the object was moved, else from `position`.
    """

    value: float
    unit: Literal["arcsec"]


class PositionMatch(TypedDict):
    """An object within the radius of a position."""

    object: ObjectSummary
    separation: PositionMatchSeparation
    """
    Derived: the great-circle angle from the position sent to the object, at the position's epoch:
    from `moved` when the object was moved, else from `position`.
    """
    position: ConePosition
    moved: MovedPosition | None
    """
    Where its space motion takes the object by the position's epoch. Null when the epochs agree, or
    the object has no proper motion.
    """
    source: Source


class MovedPositionProperMotion(TypedDict):
    ra: float
    """mu_alpha* = mu_alpha cos(dec), as SIMBAD publishes it."""
    dec: float
    unit: Literal["mas/yr"]


class MovedPosition(TypedDict):
    """
    Derived: `position` moved to the epoch of the position matched by SIMBAD's proper motion, and
    its parallax and radial velocity where SIMBAD gives them: along a straight line in space, with
    the perspective and light-time effects, as Astropy's apply_space_motion and ERFA's pmsafe move a
    star. The separation is measured from here.
    """

    ra: float
    dec: float
    unit: Literal["deg"]
    frame: Literal["ICRS"]
    epoch: float
    """The epoch it was moved to: the position's."""
    proper_motion: MovedPositionProperMotion
    uncertainty: MovedPositionUncertainty | None
    """
    One sigma: the position's larger error and its proper motion's larger error times the years
    moved, added in quadrature. Null when SIMBAD lacks either error.
    """


class MovedPositionUncertainty(TypedDict):
    """A one-sigma error on the sky, in mas."""

    kind: Literal["symmetric"]
    value: float
    unit: Literal["mas"]


class UnmatchedPosition(TypedDict):
    """No object lies within the radius."""

    query: MatchQuery
    status: Literal["unmatched"]


class InvalidPosition(TypedDict):
    query: MatchQuery
    status: Literal["invalid"]
    message: str


class MatchMetadataQueryRadius(TypedDict):
    value: float
    unit: Literal["arcsec", "arcmin", "deg"]
    deg: float
    """The radius in degrees."""


class MatchMetadataQuery(TypedDict):
    radius: MatchMetadataQueryRadius
    limit: int


class MatchMetadataCounts(TypedDict):
    matched: int
    unmatched: int
    invalid: int


class MatchMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str
    query: MatchMetadataQuery
    counts: MatchMetadataCounts
    catalogs: list[Catalog]
    """The catalogs the matched positions come from."""


class MatchRequest(TypedDict):
    positions: list[MatchPosition]
    radius: str
    """
    How far from each position to look: a number and `arcsec`, `arcmin` or `deg`, at most 60 arcsec.
    """
    limit: NotRequired[int]
    """
    How many objects to give for each position, nearest first, at most 50. 5 when left out. `total`
    counts them all.
    """


class MatchPosition(TypedDict):
    """A position to match."""

    ra: float
    """ICRS right ascension, decimal degrees from 0 up to 360."""
    dec: float
    """ICRS declination, decimal degrees from -90 to 90."""
    epoch: NotRequired[float]
    """The epoch of the position, as a Julian year (2016 for Gaia DR3). 2000 when left out."""


class NewApiKeyResponseMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str


class NewApiKeyResponse(TypedDict):
    data: NewApiKey
    metadata: NewApiKeyResponseMetadata


class NewApiKey(TypedDict):
    id: str
    """The key's id. It isn't secret: it names the key in paths."""
    name: str | None
    """The label given when the key was created."""
    prefix: str
    """
    The key's first characters, to tell keys apart. The full key is shown only when it is created.
    """
    created_at: str
    revoked_at: str | None
    """When the key was revoked. A revoked key is refused on every route."""
    connection: KeyConnection | None
    """
    For a key made when someone connected an app by signing in (OAuth, at `/mcp`), the app; null for
    a key created on the keys page. A connection has no secret anyone can send: its app sends
    short-lived access tokens, which stop working the moment the connection is revoked, and its
    `prefix` names no key. Connections don't count toward the plan's key limit.
    """
    secret: str
    """
    The key. Send it as `Authorization: Bearer <key>`. It is shown only here: Arcosmos stores a hash
    of it, so a lost key can't be recovered, only replaced.
    """


class KeyConnection(TypedDict):
    """
    An app connected to the account by signing in, as an MCP client does at `/mcp` instead of
    sending a key.
    """

    client_id: str
    """
    The app's OAuth client id. Most apps name themselves by the address of a document that describes
    them, so this is usually a URL on the app's own site.
    """


class SignInRequiredErrorBody(TypedDict):
    code: Literal["sign_in_required"]
    message: str


class SignInRequiredError(TypedDict):
    """
    The route acts for a signed-in person, and the request named none, or a session that has expired
    or signed out. Only Arcosmos's website, acting for someone signed in there, gets this far.
    """

    error: SignInRequiredErrorBody


class ForbiddenErrorBody(TypedDict):
    code: Literal["forbidden"]
    message: str


class ForbiddenError(TypedDict):
    error: ForbiddenErrorBody


class KeyLimitReachedErrorBody(TypedDict):
    code: Literal["key_limit_reached"]
    message: str


class KeyLimitReachedError(TypedDict):
    """The account already holds as many unrevoked keys as it may. Revoke one first."""

    error: KeyLimitReachedErrorBody


class NewApiKeyRequest(TypedDict):
    name: NotRequired[str]
    """A label to tell your keys apart."""


class ApiKeysResponseMetadataAccount(TypedDict):
    """The account the keys belong to."""

    id: str
    name: str


class ApiKeysResponseMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str
    account: ApiKeysResponseMetadataAccount
    """The account the keys belong to."""
    active_keys: int
    """
    How many of the account's keys are not revoked, connections left out: the keys the plan's limit
    counts.
    """
    max_active_keys: int
    """How many unrevoked keys the account may hold at once. Revoke one to create another."""
    page: Page


class ApiKeysResponse(TypedDict):
    data: list[ApiKey]
    metadata: ApiKeysResponseMetadata


class ApiKey(TypedDict):
    id: str
    """The key's id. It isn't secret: it names the key in paths."""
    name: str | None
    """The label given when the key was created."""
    prefix: str
    """
    The key's first characters, to tell keys apart. The full key is shown only when it is created.
    """
    created_at: str
    revoked_at: str | None
    """When the key was revoked. A revoked key is refused on every route."""
    connection: KeyConnection | None
    """
    For a key made when someone connected an app by signing in (OAuth, at `/mcp`), the app; null for
    a key created on the keys page. A connection has no secret anyone can send: its app sends
    short-lived access tokens, which stop working the moment the connection is revoked, and its
    `prefix` names no key. Connections don't count toward the plan's key limit.
    """


class ApiKeyResponseMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str


class ApiKeyResponse(TypedDict):
    data: ApiKeyWithUsage
    metadata: ApiKeyResponseMetadata


class ApiKeyWithUsage(TypedDict):
    id: str
    """The key's id. It isn't secret: it names the key in paths."""
    name: str | None
    """The label given when the key was created."""
    prefix: str
    """
    The key's first characters, to tell keys apart. The full key is shown only when it is created.
    """
    created_at: str
    revoked_at: str | None
    """When the key was revoked. A revoked key is refused on every route."""
    connection: KeyConnection | None
    """
    For a key made when someone connected an app by signing in (OAuth, at `/mcp`), the app; null for
    a key created on the keys page. A connection has no secret anyone can send: its app sends
    short-lived access tokens, which stop working the moment the connection is revoked, and its
    `prefix` names no key. Connections don't count toward the plan's key limit.
    """
    usage: ApiKeyUsage


class ApiKeyUsage(TypedDict):
    requests: int
    """
    Requests made with the key, whatever their status. Requests to `/api-keys` routes aren't
    counted.
    """
    first_request_at: str | None
    last_request_at: str | None
    routes: list[RouteUsage]
    """Requests per route, most used first."""


class RouteUsage(TypedDict):
    method: str
    route: str
    """The route, as the reference documents it."""
    requests: int
    last_request_at: str


class RevokedApiKeyResponseMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str


class RevokedApiKeyResponse(TypedDict):
    data: ApiKey
    metadata: RevokedApiKeyResponseMetadata


class AccountResponseMetadata(TypedDict):
    api_version: Literal["v1"]
    generated_at: str


class AccountResponse(TypedDict):
    data: Account
    metadata: AccountResponseMetadata


class AccountKeys(TypedDict):
    active: int
    """Keys that aren't revoked, connections left out."""
    max_active: int
    """How many unrevoked keys the account may hold at once."""


class Account(TypedDict):
    id: str
    name: str
    created_at: str
    role: Literal["owner", "member"] | str | None
    """
    The signed-in person's role in the account; null when the request is made with one of its keys.
    """
    plan: Plan
    quota: Quota
    keys: AccountKeys
    usage: AccountUsage


class PlanRateLimit(TypedDict):
    """The burst limit the account's keys share: about `requests` every `seconds`."""

    requests: int
    seconds: int


class Plan(TypedDict):
    id: str
    name: str
    monthly_requests: int
    """Requests the account's keys may make a month, together."""
    max_active_keys: int
    """How many unrevoked keys the account may hold at once."""
    rate_limit: PlanRateLimit
    """The burst limit the account's keys share: about `requests` every `seconds`."""


class Quota(TypedDict):
    period_start: str
    """The month's first day, in UTC."""
    resets_at: str
    """When the next month starts, in UTC."""
    limit: int
    """The plan's monthly requests."""
    used: int
    """Requests counted this month. It can pass `limit` by what was in flight."""
    remaining: int
    """Requests left this month, never below 0."""


class AccountUsageByStatus(TypedDict):
    success: int
    """Answered with a 2xx or 3xx status."""
    client_error: int
    """Answered with a 4xx status, such as a 400, 404 or 429."""
    server_error: int
    """Answered with a 5xx status."""


AccountUsage = TypedDict(
    "AccountUsage",
    {
        # The start of the period: midnight UTC, `days` - 1 days before today.
        "from": "str",
        # The end of the period: when the response was made.
        "to": "str",
        # How many days, today included, the period covers.
        "days": "int",
        # Requests made with the account's keys in the period, whatever their status.
        "requests": "int",
        "by_status": "AccountUsageByStatus",
        # Every day of the period, oldest first, including days with none.
        "by_day": "list[DayUsage]",
        # Requests per route, most used first.
        "by_route": "list[AccountRouteUsage]",
        # Requests per key, most used first: every unrevoked key, and every revoked key used [...]
        "by_key": "list[AccountKeyUsage]",
    },
)


class DayUsage(TypedDict):
    date: str
    """A day in UTC."""
    requests: int


class AccountRouteUsage(TypedDict):
    method: str
    route: str
    """The route, as the reference documents it."""
    requests: int


class AccountKeyUsage(TypedDict):
    id: str
    name: str | None
    prefix: str
    revoked_at: str | None
    connection: KeyConnection | None
    """
    For a key made when someone connected an app by signing in (OAuth, at `/mcp`), the app; null for
    a key created on the keys page. A connection has no secret anyone can send: its app sends
    short-lived access tokens, which stop working the moment the connection is revoked, and its
    `prefix` names no key. Connections don't count toward the plan's key limit.
    """
    requests: int
    last_request_at: str | None
    """The key's last request in the period."""


Resolution: TypeAlias = "ResolutionById | ResolutionByIdentifier"
"""How the request was resolved to an object."""


ResolveEntry: TypeAlias = "ResolvedIdentifier | AmbiguousIdentifier | UnknownIdentifier | InvalidIdentifier"
"""What one identifier resolved to."""


MatchEntry: TypeAlias = "MatchedPosition | UnmatchedPosition | InvalidPosition"
"""What one position matched."""
