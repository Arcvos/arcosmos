"""The API's routes as methods, sync and async, grouped as its paths are. Generated from
Arcosmos API v1 by scripts/generate.py: don't edit by hand.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import TYPE_CHECKING, Any, Literal, Protocol, TypeAlias, cast

from ._paging import AsyncPaged, Page
from .types import (
    AccountResponse,
    ApiKeyResponse,
    BrightStar,
    BrightStarsResponse,
    CatalogConeResponse,
    CatalogConeRow,
    CatalogResponse,
    CatalogRowResponse,
    CatalogsResponse,
    ClassificationsResponse,
    ConeMatch,
    DistanceBetweenResponse,
    Exoplanet,
    ExoplanetCandidate,
    ExoplanetCandidateResponse,
    ExoplanetCandidateSearchResponse,
    ExoplanetSearchResponse,
    HierarchyLink,
    HierarchyResponse,
    MatchPosition,
    MatchResponse,
    NamesResponse,
    NearbyResponse,
    NearbyStar,
    ObjectConeResponse,
    ObjectExoplanetCandidatesResponse,
    ObjectResponse,
    PlanetsResponse,
    PointNearbyResponse,
    ResolveResponse,
    RevokedApiKeyResponse,
    SkyConeResponse,
    SolutionsResponse,
    Star,
    StarSearchResponse,
    SystemResponse,
    TypeResponse,
    TypesResponse,
)

if TYPE_CHECKING:
    from astropy.units import Quantity

#: A quantity in a query: text with a unit, as the API takes it ("10 ly"), or an Astropy Quantity.
QuantityLike: TypeAlias = "str | Quantity"


class _SyncCaller(Protocol):
    def _call(
        self, operation: str, *, path: Mapping[str, str] | None = None,
        query: Mapping[str, object] | None = None, body: Mapping[str, object] | None = None,
    ) -> Any: ...

    def _paged(
        self, operation: str, *, path: Mapping[str, str] | None = None, query: Mapping[str, object] | None = None,
    ) -> Page[Any, Any]: ...


class _AsyncCaller(Protocol):
    async def _call(
        self, operation: str, *, path: Mapping[str, str] | None = None,
        query: Mapping[str, object] | None = None, body: Mapping[str, object] | None = None,
    ) -> Any: ...

    def _paged(
        self, operation: str, *, path: Mapping[str, str] | None = None, query: Mapping[str, object] | None = None,
    ) -> AsyncPaged[Any, Any]: ...


class ObjectsResource:
    """Objects by name, designation or id, and what relates to them: `/objects`."""

    def __init__(self, client: _SyncCaller) -> None:
        self._client = client

    def get(self, identifier: str) -> ObjectResponse:
        """Look up an object.

        `GET /objects/{identifier}`

        Args:
            identifier: A name (`Proxima Centauri`), a designation (`HD 209458 b`, `Gaia DR3
                5853498713190525696`) or an object id.
        """
        return cast(ObjectResponse, self._client._call(
            "getObject",
            path={"identifier": identifier},
        ))

    def planets(self, identifier: str) -> PlanetsResponse:
        """List the planets an object hosts.

        `GET /objects/{identifier}/planets`

        Args:
            identifier: The host: a name, designation or object id.
        """
        return cast(PlanetsResponse, self._client._call(
            "listPlanets",
            path={"identifier": identifier},
        ))

    def nearby(
        self,
        identifier: str,
        *,
        radius: QuantityLike,
        has_planets: Literal[True] | None = None,
        limit: int | None = None,
        cursor: str | None = None,
    ) -> Page[NearbyResponse, NearbyStar]:
        """List stars near an object.

        `GET /objects/{identifier}/nearby`

        Returns the first page. Iterate it for every result, page after page.

        Args:
            identifier: The center: a name, designation or object id.
            radius: How far to search: a number and a unit, `pc` or `ly`. At most 100 pc. Text
                with a unit, or an Astropy Quantity (pc, ly).
            has_planets: With `true`, only stars the NASA Exoplanet Archive lists planets for.
                Leave it out for every star.
            limit: Stars per page.
            cursor: The previous page's `metadata.page.next_cursor`, to get the next page. Leave
                it out for the first page.
        """
        return self._client._paged(
            "listNearbyStars",
            path={"identifier": identifier},
            query={"radius": radius, "has_planets": has_planets, "limit": limit, "cursor": cursor},
        )

    def distance(self, identifier: str, other: str) -> DistanceBetweenResponse:
        """The distance between two stars.

        `GET /objects/{identifier}/distance/{other}`

        Args:
            identifier: One star: a name, designation or object id.
            other: The other star.
        """
        return cast(DistanceBetweenResponse, self._client._call(
            "getDistance",
            path={"identifier": identifier, "other": other},
        ))

    def resolve(self, *, identifiers: Sequence[str]) -> ResolveResponse:
        """Resolve many identifiers.

        `POST /objects/resolve`

        Args:
        """
        return cast(ResolveResponse, self._client._call(
            "resolveIdentifiers",
            body={"identifiers": identifiers},
        ))

    def members(
        self,
        identifier: str,
        *,
        limit: int | None = None,
        cursor: str | None = None,
    ) -> Page[HierarchyResponse, HierarchyLink]:
        """List the objects an object contains.

        `GET /objects/{identifier}/members`

        Returns the first page. Iterate it for every result, page after page.

        Args:
            limit: Links per page.
            cursor: The previous page's `metadata.page.next_cursor`, to get the next page. Leave
                it out for the first page.
        """
        return self._client._paged(
            "listMembers",
            path={"identifier": identifier},
            query={"limit": limit, "cursor": cursor},
        )

    def parents(
        self,
        identifier: str,
        *,
        limit: int | None = None,
        cursor: str | None = None,
    ) -> Page[HierarchyResponse, HierarchyLink]:
        """List the objects an object belongs to.

        `GET /objects/{identifier}/parents`

        Returns the first page. Iterate it for every result, page after page.

        Args:
            limit: Links per page.
            cursor: The previous page's `metadata.page.next_cursor`, to get the next page. Leave
                it out for the first page.
        """
        return self._client._paged(
            "listParents",
            path={"identifier": identifier},
            query={"limit": limit, "cursor": cursor},
        )

    def solutions(self, identifier: str) -> SolutionsResponse:
        """List every published parameter set.

        `GET /objects/{identifier}/solutions`

        Args:
        """
        return cast(SolutionsResponse, self._client._call(
            "listSolutions",
            path={"identifier": identifier},
        ))

    def system(self, identifier: str) -> SystemResponse:
        """An object's star system.

        `GET /objects/{identifier}/system`

        Args:
        """
        return cast(SystemResponse, self._client._call(
            "getSystem",
            path={"identifier": identifier},
        ))

    def cone(
        self,
        identifier: str,
        *,
        radius: QuantityLike,
        limit: int | None = None,
        cursor: str | None = None,
    ) -> Page[ObjectConeResponse, ConeMatch]:
        """List objects within an angle of an object.

        `GET /objects/{identifier}/cone`

        Returns the first page. Iterate it for every result, page after page.

        Args:
            identifier: The center: a name, designation or object id.
            radius: The cone's radius: a number and `arcsec`, `arcmin` or `deg`. At most 1 deg.
                Text with a unit, or an Astropy Quantity (arcsec, arcmin, deg).
            limit: Objects per page.
            cursor: The previous page's `metadata.page.next_cursor`, to get the next page. Leave
                it out for the first page.
        """
        return self._client._paged(
            "listObjectsAround",
            path={"identifier": identifier},
            query={"radius": radius, "limit": limit, "cursor": cursor},
        )

    def classifications(self, identifier: str) -> ClassificationsResponse:
        """List every type SIMBAD assigns an object.

        `GET /objects/{identifier}/classifications`

        Args:
        """
        return cast(ClassificationsResponse, self._client._call(
            "listClassifications",
            path={"identifier": identifier},
        ))

    def exoplanet_candidates(self, identifier: str) -> ObjectExoplanetCandidatesResponse:
        """List the Gaia DR4 exoplanet candidates an object hosts.

        `GET /objects/{identifier}/exoplanet-candidates`

        Args:
            identifier: The host: a name, designation or object id.
        """
        return cast(ObjectExoplanetCandidatesResponse, self._client._call(
            "listObjectExoplanetCandidates",
            path={"identifier": identifier},
        ))


class SkyResource:
    """Searches by position: `/sky`."""

    def __init__(self, client: _SyncCaller) -> None:
        self._client = client

    def nearby(
        self,
        *,
        ra: float,
        dec: float,
        distance: QuantityLike,
        radius: QuantityLike,
        has_planets: Literal[True] | None = None,
        limit: int | None = None,
        cursor: str | None = None,
    ) -> Page[PointNearbyResponse, NearbyStar]:
        """List stars near a point in space.

        `GET /sky/nearby`

        Returns the first page. Iterate it for every result, page after page.

        Args:
            ra: Right ascension, ICRS, in decimal degrees: 0 up to 360.
            dec: Declination, ICRS, in decimal degrees: -90 to 90.
            distance: The point's distance from the Sun: a number and a unit, `pc` or `ly`. At
                most 1000 pc. Text with a unit, or an Astropy Quantity (pc, ly).
            radius: How far to search: a number and a unit, `pc` or `ly`. At most 100 pc. Text
                with a unit, or an Astropy Quantity (pc, ly).
            has_planets: With `true`, only stars the NASA Exoplanet Archive lists planets for.
                Leave it out for every star.
            limit: Stars per page.
            cursor: The previous page's `metadata.page.next_cursor`, to get the next page. Leave
                it out for the first page.
        """
        return self._client._paged(
            "listStarsNearPoint",
            query={"ra": ra, "dec": dec, "distance": distance, "radius": radius, "has_planets": has_planets, "limit": limit, "cursor": cursor},
        )

    def cone(
        self,
        *,
        ra: float,
        dec: float,
        radius: QuantityLike,
        limit: int | None = None,
        cursor: str | None = None,
    ) -> Page[SkyConeResponse, ConeMatch]:
        """List objects within an angle of a position.

        `GET /sky/cone`

        Returns the first page. Iterate it for every result, page after page.

        Args:
            ra: Right ascension, ICRS, in decimal degrees: 0 up to 360.
            dec: Declination, ICRS, in decimal degrees: -90 to 90.
            radius: The cone's radius: a number and `arcsec`, `arcmin` or `deg`. At most 1 deg.
                Text with a unit, or an Astropy Quantity (arcsec, arcmin, deg).
            limit: Objects per page.
            cursor: The previous page's `metadata.page.next_cursor`, to get the next page. Leave
                it out for the first page.
        """
        return self._client._paged(
            "searchCone",
            query={"ra": ra, "dec": dec, "radius": radius, "limit": limit, "cursor": cursor},
        )

    def match(
        self,
        *,
        positions: Sequence[MatchPosition],
        radius: QuantityLike,
        limit: int | None = None,
    ) -> MatchResponse:
        """Cross-match positions.

        `POST /sky/match`

        Args:
            radius: How far from each position to look: a number and `arcsec`, `arcmin` or
                `deg`, at most 60 arcsec. Text with a unit, or an Astropy Quantity (arcsec, arcmin,
                deg).
            limit: How many objects to give for each position, nearest first, at most 50. 5 when
                left out. `total` counts them all.
        """
        return cast(MatchResponse, self._client._call(
            "matchPositions",
            body={"positions": positions, "radius": radius, "limit": limit},
        ))


class StarsResource:
    """The nearby-stars table and the brightest stars: `/stars`."""

    def __init__(self, client: _SyncCaller) -> None:
        self._client = client

    def search(
        self,
        *,
        distance_min: QuantityLike | None = None,
        distance_max: QuantityLike | None = None,
        g_mag_min: QuantityLike | None = None,
        g_mag_max: QuantityLike | None = None,
        absolute_g_mag_min: QuantityLike | None = None,
        absolute_g_mag_max: QuantityLike | None = None,
        bp_rp_min: QuantityLike | None = None,
        bp_rp_max: QuantityLike | None = None,
        parallax_over_error_min: float | None = None,
        has_planets: Literal[True] | None = None,
        sort: Literal["distance", "g_mag", "absolute_g_mag", "bp_rp"] | None = None,
        order: Literal["asc", "desc"] | None = None,
        limit: int | None = None,
        cursor: str | None = None,
    ) -> Page[StarSearchResponse, Star]:
        """Search nearby stars.

        `GET /stars`

        Returns the first page. Iterate it for every result, page after page.

        Args:
            distance_min: Nearest distance from the Sun, `1000 / parallax`. Written as a number
                and a unit: `pc` or `ly`. Text with a unit, or an Astropy Quantity (pc, ly).
            distance_max: Farthest distance from the Sun, `1000 / parallax`. Written as a number
                and a unit: `pc` or `ly`. Text with a unit, or an Astropy Quantity (pc, ly).
            g_mag_min: Lower bound on apparent Gaia G (`photometry.g_mag`): leaves out the stars
                brighter than it. Written as a number, which may be negative, and the unit `mag`.
                Text with a unit, or an Astropy Quantity (mag).
            g_mag_max: Upper bound on apparent Gaia G: leaves out the stars fainter than it, so
                `6 mag` keeps the stars at least as bright as G = 6. Written as a number, which may
                be negative, and the unit `mag`. Text with a unit, or an Astropy Quantity (mag).
            absolute_g_mag_min: Lower bound on the derived absolute G magnitude
                (`photometry.absolute_g_mag`): leaves out the stars more luminous than it. Written
                as a number, which may be negative, and the unit `mag`. Text with a unit, or an
                Astropy Quantity (mag).
            absolute_g_mag_max: Upper bound on the derived absolute G magnitude: leaves out the
                stars less luminous than it. The Sun's is about 4.7. Written as a number, which may
                be negative, and the unit `mag`. Text with a unit, or an Astropy Quantity (mag).
            bp_rp_min: Lower bound on the derived color BP - RP (`photometry.bp_rp`): leaves out
                the stars bluer than it. Written as a number, which may be negative, and the unit
                `mag`. Text with a unit, or an Astropy Quantity (mag).
            bp_rp_max: Upper bound on the derived color BP - RP: leaves out the stars redder
                than it. The Sun's is about 0.82. Written as a number, which may be negative, and
                the unit `mag`. Text with a unit, or an Astropy Quantity (mag).
            parallax_over_error_min: Only stars whose parallax is at least this many times its
                error (`parallax / sigma_parallax`), a plain number. `10` keeps parallaxes known to
                10%, for which `1000 / parallax` is close to unbiased and the parallax adds at most
                about 0.22 mag to the absolute magnitude's uncertainty. The Sun, with no parallax
                but an exact distance, always passes. Left out, no star is excluded for its
                parallax.
            has_planets: With `true`, only stars the NASA Exoplanet Archive lists planets for.
                Leave it out for every star.
            sort: The order: `distance` from the Sun, `g_mag` (apparent G), `absolute_g_mag`, or
                `bp_rp`. Ties are broken by catalog and row.
            order: `asc` smallest value first: nearest, brightest or bluest. `desc` largest
                first. Stars without the value still come last.
            limit: Stars per page.
            cursor: The previous page's `metadata.page.next_cursor`, to get the next page.
                Repeat the same filters, sort and order with it. Leave it out for the first page.
        """
        return self._client._paged(
            "searchStars",
            query={"distance_min": distance_min, "distance_max": distance_max, "g_mag_min": g_mag_min, "g_mag_max": g_mag_max, "absolute_g_mag_min": absolute_g_mag_min, "absolute_g_mag_max": absolute_g_mag_max, "bp_rp_min": bp_rp_min, "bp_rp_max": bp_rp_max, "parallax_over_error_min": parallax_over_error_min, "has_planets": has_planets, "sort": sort, "order": order, "limit": limit, "cursor": cursor},
        )

    def bright(
        self,
        *,
        hp_mag_max: QuantityLike | None = None,
        limit: int | None = None,
        cursor: str | None = None,
    ) -> Page[BrightStarsResponse, BrightStar]:
        """List the brightest stars.

        `GET /stars/bright`

        Returns the first page. Iterate it for every result, page after page.

        Args:
            hp_mag_max: Upper bound on the Hipparcos magnitude Hp: leaves out the stars fainter
                than it. A number, which may be negative, and the unit `mag`. Left out, every
                Hipparcos star is listed. Text with a unit, or an Astropy Quantity (mag).
            limit: Stars per page.
            cursor: The previous page's `metadata.page.next_cursor`, to get the next page.
                Repeat the same `hp_mag_max` with it. Leave it out for the first page.
        """
        return self._client._paged(
            "listBrightStars",
            query={"hp_mag_max": hp_mag_max, "limit": limit, "cursor": cursor},
        )

    def all(self) -> bytes:
        """Every nearby star, as Apache Arrow.

        `GET /stars/all`
        """
        return cast(bytes, self._client._call("allStars"))


class ExoplanetsResource:
    """The NASA Exoplanet Archive's planets and Gaia DR4's exoplanet candidates: `/exoplanets`."""

    def __init__(self, client: _SyncCaller) -> None:
        self._client = client

    def search(
        self,
        *,
        distance_min: QuantityLike | None = None,
        distance_max: QuantityLike | None = None,
        host_distance_min: QuantityLike | None = None,
        host_distance_max: QuantityLike | None = None,
        radius_min: QuantityLike | None = None,
        radius_max: QuantityLike | None = None,
        mass_min: QuantityLike | None = None,
        mass_max: QuantityLike | None = None,
        mass_basis: Sequence[Literal["mass_radius_relation", "msini", "mass"]] | None = None,
        orbital_period_min: QuantityLike | None = None,
        orbital_period_max: QuantityLike | None = None,
        equilibrium_temperature_min: QuantityLike | None = None,
        equilibrium_temperature_max: QuantityLike | None = None,
        insolation_flux_min: QuantityLike | None = None,
        insolation_flux_max: QuantityLike | None = None,
        discovery_method: Sequence[Literal["orbital_brightness_modulation", "pulsation_timing_variations", "transit_timing_variations", "eclipse_timing_variations", "radial_velocity", "disk_kinematics", "pulsar_timing", "microlensing", "astrometry", "transit", "imaging"]] | None = None,
        discovery_year_min: int | None = None,
        discovery_year_max: int | None = None,
        calculated: Literal["include", "exclude"] | None = None,
        sort: Literal["distance", "name", "radius", "mass", "orbital_period", "equilibrium_temperature", "insolation_flux", "discovery_year", "host_distance"] | None = None,
        order: Literal["asc", "desc"] | None = None,
        limit: int | None = None,
        cursor: str | None = None,
    ) -> Page[ExoplanetSearchResponse, Exoplanet]:
        """Search exoplanets.

        `GET /exoplanets`

        Returns the first page. Iterate it for every result, page after page.

        Args:
            distance_min: Nearest system distance from the Sun (`sy_dist`). A number and a unit:
                `pc` or `ly`. Text with a unit, or an Astropy Quantity (pc, ly).
            distance_max: Farthest system distance from the Sun (`sy_dist`). A number and a
                unit: `pc` or `ly`. Text with a unit, or an Astropy Quantity (pc, ly).
            host_distance_min: Nearest derived distance of the host from the Sun
                (`host_distance`, see Two distances above). A number and a unit: `pc` or `ly`. Text
                with a unit, or an Astropy Quantity (pc, ly).
            host_distance_max: Farthest derived distance of the host from the Sun
                (`host_distance`, see Two distances above). A number and a unit: `pc` or `ly`. Text
                with a unit, or an Astropy Quantity (pc, ly).
            radius_min: Smallest planet radius (`pl_rade`). A number and a unit: `R_earth` or
                `R_jup`. Text with a unit, or an Astropy Quantity (R_earth, R_jup).
            radius_max: Largest planet radius (`pl_rade`). A number and a unit: `R_earth` or
                `R_jup`. Text with a unit, or an Astropy Quantity (R_earth, R_jup).
            mass_min: Smallest planet mass (`pl_bmasse`, see Mass above). A number and a unit:
                `M_earth` or `M_jup`. Text with a unit, or an Astropy Quantity (M_earth, M_jup).
            mass_max: Largest planet mass (`pl_bmasse`, see Mass above). A number and a unit:
                `M_earth` or `M_jup`. Text with a unit, or an Astropy Quantity (M_earth, M_jup).
            mass_basis: Only planets whose mass is of these kinds, comma-separated: `mass` a
                true mass (the archive's `Mass`, or `Msin(i)/sin(i)`: M sin i divided by a
                separately measured sin i), `msini` a minimum mass M sin i, `mass_radius_relation` a
                mass the archive calculated from the radius. Planets with no mass are left out.
            orbital_period_min: Shortest orbital period (`pl_orbper`). A number and a unit: `d`,
                `h` or `yr`. `yr` is a Julian year, 365.25 days. Text with a unit, or an Astropy
                Quantity (d, h, yr).
            orbital_period_max: Longest orbital period (`pl_orbper`). A number and a unit: `d`,
                `h` or `yr`. `yr` is a Julian year, 365.25 days. Text with a unit, or an Astropy
                Quantity (d, h, yr).
            equilibrium_temperature_min: Lowest equilibrium temperature (`pl_eqt`). A number and
                a unit: `K`. Text with a unit, or an Astropy Quantity (K).
            equilibrium_temperature_max: Highest equilibrium temperature (`pl_eqt`). A number
                and a unit: `K`. Text with a unit, or an Astropy Quantity (K).
            insolation_flux_min: Least insolation (`pl_insol`), relative to what Earth receives.
                A number and a unit: `S_earth`. Text with a unit, or an Astropy Quantity (S_earth).
            insolation_flux_max: Most insolation (`pl_insol`), relative to what Earth receives.
                A number and a unit: `S_earth`. Text with a unit, or an Astropy Quantity (S_earth).
            discovery_method: Only planets discovered by one of these methods, comma-separated
                (`discoverymethod`, in lower case with underscores): `transit`, `radial_velocity`,
                `microlensing`, `imaging`, `transit_timing_variations`, `eclipse_timing_variations`,
                `orbital_brightness_modulation`, `pulsar_timing`, `astrometry`,
                `pulsation_timing_variations`, `disk_kinematics`.
            discovery_year_min: Earliest discovery year (`disc_year`).
            discovery_year_max: Latest discovery year (`disc_year`).
            calculated: With `exclude`, a value the archive calculated itself (see Calculated
                values above) never satisfies a range bound, as if the archive had none. It changes
                which planets match, not what each result contains.
            sort: The order: `distance` (`system_distance`), `host_distance` (the host's derived
                distance), `name` (the archive's name, by character code), or one of the quantities
                above, by its published value. Ties are broken by name.
            order: `asc` smallest first, `desc` largest first. Planets without a value still
                come last.
            limit: Planets per page.
            cursor: The previous page's `metadata.page.next_cursor`, to get the next page.
                Repeat the same filters and order with it. Leave it out for the first page.
        """
        return self._client._paged(
            "searchExoplanets",
            query={"distance_min": distance_min, "distance_max": distance_max, "host_distance_min": host_distance_min, "host_distance_max": host_distance_max, "radius_min": radius_min, "radius_max": radius_max, "mass_min": mass_min, "mass_max": mass_max, "mass_basis": mass_basis, "orbital_period_min": orbital_period_min, "orbital_period_max": orbital_period_max, "equilibrium_temperature_min": equilibrium_temperature_min, "equilibrium_temperature_max": equilibrium_temperature_max, "insolation_flux_min": insolation_flux_min, "insolation_flux_max": insolation_flux_max, "discovery_method": discovery_method, "discovery_year_min": discovery_year_min, "discovery_year_max": discovery_year_max, "calculated": calculated, "sort": sort, "order": order, "limit": limit, "cursor": cursor},
        )

    def candidates(
        self,
        *,
        method: Sequence[Literal["radial_velocity", "astrometry", "transit"]] | None = None,
        flagged: Literal["include", "exclude"] | None = None,
        confirmed: Literal["include", "exclude", "only"] | None = None,
        distance_max: QuantityLike | None = None,
        sort: Literal["id", "distance"] | None = None,
        order: Literal["asc", "desc"] | None = None,
        limit: int | None = None,
        cursor: str | None = None,
    ) -> Page[ExoplanetCandidateSearchResponse, ExoplanetCandidate]:
        """Search Gaia DR4 exoplanet candidates.

        `GET /exoplanets/candidates`

        Returns the first page. Iterate it for every result, page after page.

        Args:
            method: Only candidates found by one of these methods, comma-separated: `astrometry`
                (Gaia-ASOI), `transit` (Gaia-TROI), `radial_velocity` (Gaia-RVOI).
            flagged: With `exclude`, candidates ESA's comments flag (see `flags`: false
                positives, and those it wants reviewed) are left out.
            confirmed: `only` the candidates since confirmed (`confirmed_as`, such as Gaia-4),
                `exclude` the others.
            distance_max: Farthest host distance (see Distance above). A number and a unit: `pc`
                or `ly`. Text with a unit, or an Astropy Quantity (pc, ly).
            sort: The order: `id`, ESA's candidate id by character code (by method, then
                number), or `distance`. Ties are broken by id.
            order: `asc` smallest first, `desc` largest first. Candidates without a distance
                still come last.
            limit: Candidates per page.
            cursor: The previous page's `metadata.page.next_cursor`, to get the next page.
                Repeat the same filters and order with it. Leave it out for the first page.
        """
        return self._client._paged(
            "searchExoplanetCandidates",
            query={"method": method, "flagged": flagged, "confirmed": confirmed, "distance_max": distance_max, "sort": sort, "order": order, "limit": limit, "cursor": cursor},
        )

    def candidate(self, id: str) -> ExoplanetCandidateResponse:
        """Look up a Gaia DR4 exoplanet candidate.

        `GET /exoplanets/candidates/{id}`

        Args:
            id: The candidate id.
        """
        return cast(ExoplanetCandidateResponse, self._client._call(
            "getExoplanetCandidate",
            path={"id": id},
        ))

    def all(self) -> bytes:
        """Every exoplanet, as Apache Arrow.

        `GET /exoplanets/all`
        """
        return cast(bytes, self._client._call("allExoplanets"))


class CatalogsResource:
    """The catalogs behind every value, their releases and rows: `/catalogs`."""

    def __init__(self, client: _SyncCaller) -> None:
        self._client = client

    def list(self) -> CatalogsResponse:
        """List the hosted catalogs.

        `GET /catalogs`
        """
        return cast(CatalogsResponse, self._client._call("listCatalogs"))

    def get(self, id: str) -> CatalogResponse:
        """Look up a catalog.

        `GET /catalogs/{id}`

        Args:
            id: The catalog id, as `GET /catalogs` and `source.catalog` give it.
        """
        return cast(CatalogResponse, self._client._call("getCatalog", path={"id": id}))

    def record(self, id: str, key: str) -> CatalogRowResponse:
        """Look up a catalog record.

        `GET /catalogs/{id}/records/{key}`

        Args:
            id: The catalog id, as `source.catalog` gives it.
            key: The record key, as `source.record` gives it.
        """
        return cast(CatalogRowResponse, self._client._call(
            "getCatalogRecord",
            path={"id": id, "key": key},
        ))

    def cone(
        self,
        id: str,
        *,
        ra: float,
        dec: float,
        radius: QuantityLike,
        g_mag_min: QuantityLike | None = None,
        g_mag_max: QuantityLike | None = None,
        parallax_min: QuantityLike | None = None,
        parallax_max: QuantityLike | None = None,
        parallax_over_error_min: float | None = None,
        limit: int | None = None,
        cursor: str | None = None,
    ) -> Page[CatalogConeResponse, CatalogConeRow]:
        """Search a catalog's rows by position.

        `GET /catalogs/{id}/cone`

        Returns the first page. Iterate it for every result, page after page.

        Args:
            id: The catalog: so far only `gaia-dr3`.
            ra: Right ascension of the center, ICRS decimal degrees.
            dec: Declination of the center, ICRS decimal degrees.
            radius: The cone's radius: a number and `arcsec`, `arcmin` or `deg`, at most 1 deg.
                Text with a unit, or an Astropy Quantity (arcsec, arcmin, deg).
            g_mag_min: Lower bound on G (`phot_g_mean_mag`): leaves out the sources brighter
                than it. Written as a number, which may be negative, and the unit `mag`. Text with a
                unit, or an Astropy Quantity (mag).
            g_mag_max: Upper bound on G: leaves out the sources fainter than it. Written as a
                number, which may be negative, and the unit `mag`. Text with a unit, or an Astropy
                Quantity (mag).
            parallax_min: Lower bound on `parallax`: `1 mas` keeps the sources nearer than about
                1 kpc. A parallax is noisy, and can be negative; pair it with
                `parallax_over_error_min`. Written as a number and a unit: `mas` or `arcsec`. Text
                with a unit, or an Astropy Quantity (mas, arcsec).
            parallax_max: Upper bound on `parallax`. Written as a number and a unit: `mas` or
                `arcsec`. Text with a unit, or an Astropy Quantity (mas, arcsec).
            parallax_over_error_min: Only sources whose parallax is at least this many times its
                error (`parallax / parallax_error`), a plain number. `5` keeps parallaxes known to
                20%.
            limit: The most rows a page holds, at most 1000. 100 when left out.
            cursor: The previous page's `metadata.page.next_cursor`, to get the next page. Leave
                it out for the first page.
        """
        return self._client._paged(
            "catalogCone",
            path={"id": id},
            query={"ra": ra, "dec": dec, "radius": radius, "g_mag_min": g_mag_min, "g_mag_max": g_mag_max, "parallax_min": parallax_min, "parallax_max": parallax_max, "parallax_over_error_min": parallax_over_error_min, "limit": limit, "cursor": cursor},
        )


class TypesResource:
    """Canonical types and SIMBAD's: `/types`."""

    def __init__(self, client: _SyncCaller) -> None:
        self._client = client

    def list(self) -> TypesResponse:
        """List the object types.

        `GET /types`
        """
        return cast(TypesResponse, self._client._call("listTypes"))

    def get(self, otype: str) -> TypeResponse:
        """Look up a SIMBAD object type.

        `GET /types/{otype}`

        Args:
            otype: A SIMBAD type code, as `otype` gives it.
        """
        return cast(TypeResponse, self._client._call("getType", path={"otype": otype}))


class NamesResource:
    """Name completion: `/names`."""

    def __init__(self, client: _SyncCaller) -> None:
        self._client = client

    def complete(self, *, q: str, limit: int | None = None) -> NamesResponse:
        """Complete a name as it is typed.

        `GET /names`

        Args:
            q: What has been typed so far.
            limit: How many names to give, at most 20. 8 when left out.
        """
        return cast(NamesResponse, self._client._call(
            "completeNames",
            query={"q": q, "limit": limit},
        ))


class AccountResource:
    """The account a key belongs to: `/account`. Not counted toward the quota."""

    def __init__(self, client: _SyncCaller) -> None:
        self._client = client

    def get(self) -> AccountResponse:
        """Get the account, its quota and its usage.

        `GET /account`
        """
        return cast(AccountResponse, self._client._call("getAccount"))


class ApiKeysResource:
    """A key's own usage, and revoking it: `/api-keys`. Keys are made on the website."""

    def __init__(self, client: _SyncCaller) -> None:
        self._client = client

    def get(self, id: str) -> ApiKeyResponse:
        """Look up an API key and its usage.

        `GET /api-keys/{id}`

        Args:
            id: The key's id, as `POST /api-keys` returns it.
        """
        return cast(ApiKeyResponse, self._client._call("getApiKey", path={"id": id}))

    def revoke(self, id: str) -> RevokedApiKeyResponse:
        """Revoke an API key.

        `DELETE /api-keys/{id}`

        Args:
            id: The key's id, as `POST /api-keys` returns it.
        """
        return cast(RevokedApiKeyResponse, self._client._call("revokeApiKey", path={"id": id}))


class AsyncObjectsResource:
    """Objects by name, designation or id, and what relates to them: `/objects`."""

    def __init__(self, client: _AsyncCaller) -> None:
        self._client = client

    async def get(self, identifier: str) -> ObjectResponse:
        """Look up an object.

        `GET /objects/{identifier}`

        Args:
            identifier: A name (`Proxima Centauri`), a designation (`HD 209458 b`, `Gaia DR3
                5853498713190525696`) or an object id.
        """
        return cast(ObjectResponse, await self._client._call(
            "getObject",
            path={"identifier": identifier},
        ))

    async def planets(self, identifier: str) -> PlanetsResponse:
        """List the planets an object hosts.

        `GET /objects/{identifier}/planets`

        Args:
            identifier: The host: a name, designation or object id.
        """
        return cast(PlanetsResponse, await self._client._call(
            "listPlanets",
            path={"identifier": identifier},
        ))

    def nearby(
        self,
        identifier: str,
        *,
        radius: QuantityLike,
        has_planets: Literal[True] | None = None,
        limit: int | None = None,
        cursor: str | None = None,
    ) -> AsyncPaged[NearbyResponse, NearbyStar]:
        """List stars near an object.

        `GET /objects/{identifier}/nearby`

        Returns the first page. Iterate it for every result, page after page.

        Args:
            identifier: The center: a name, designation or object id.
            radius: How far to search: a number and a unit, `pc` or `ly`. At most 100 pc. Text
                with a unit, or an Astropy Quantity (pc, ly).
            has_planets: With `true`, only stars the NASA Exoplanet Archive lists planets for.
                Leave it out for every star.
            limit: Stars per page.
            cursor: The previous page's `metadata.page.next_cursor`, to get the next page. Leave
                it out for the first page.
        """
        return self._client._paged(
            "listNearbyStars",
            path={"identifier": identifier},
            query={"radius": radius, "has_planets": has_planets, "limit": limit, "cursor": cursor},
        )

    async def distance(self, identifier: str, other: str) -> DistanceBetweenResponse:
        """The distance between two stars.

        `GET /objects/{identifier}/distance/{other}`

        Args:
            identifier: One star: a name, designation or object id.
            other: The other star.
        """
        return cast(DistanceBetweenResponse, await self._client._call(
            "getDistance",
            path={"identifier": identifier, "other": other},
        ))

    async def resolve(self, *, identifiers: Sequence[str]) -> ResolveResponse:
        """Resolve many identifiers.

        `POST /objects/resolve`

        Args:
        """
        return cast(ResolveResponse, await self._client._call(
            "resolveIdentifiers",
            body={"identifiers": identifiers},
        ))

    def members(
        self,
        identifier: str,
        *,
        limit: int | None = None,
        cursor: str | None = None,
    ) -> AsyncPaged[HierarchyResponse, HierarchyLink]:
        """List the objects an object contains.

        `GET /objects/{identifier}/members`

        Returns the first page. Iterate it for every result, page after page.

        Args:
            limit: Links per page.
            cursor: The previous page's `metadata.page.next_cursor`, to get the next page. Leave
                it out for the first page.
        """
        return self._client._paged(
            "listMembers",
            path={"identifier": identifier},
            query={"limit": limit, "cursor": cursor},
        )

    def parents(
        self,
        identifier: str,
        *,
        limit: int | None = None,
        cursor: str | None = None,
    ) -> AsyncPaged[HierarchyResponse, HierarchyLink]:
        """List the objects an object belongs to.

        `GET /objects/{identifier}/parents`

        Returns the first page. Iterate it for every result, page after page.

        Args:
            limit: Links per page.
            cursor: The previous page's `metadata.page.next_cursor`, to get the next page. Leave
                it out for the first page.
        """
        return self._client._paged(
            "listParents",
            path={"identifier": identifier},
            query={"limit": limit, "cursor": cursor},
        )

    async def solutions(self, identifier: str) -> SolutionsResponse:
        """List every published parameter set.

        `GET /objects/{identifier}/solutions`

        Args:
        """
        return cast(SolutionsResponse, await self._client._call(
            "listSolutions",
            path={"identifier": identifier},
        ))

    async def system(self, identifier: str) -> SystemResponse:
        """An object's star system.

        `GET /objects/{identifier}/system`

        Args:
        """
        return cast(SystemResponse, await self._client._call(
            "getSystem",
            path={"identifier": identifier},
        ))

    def cone(
        self,
        identifier: str,
        *,
        radius: QuantityLike,
        limit: int | None = None,
        cursor: str | None = None,
    ) -> AsyncPaged[ObjectConeResponse, ConeMatch]:
        """List objects within an angle of an object.

        `GET /objects/{identifier}/cone`

        Returns the first page. Iterate it for every result, page after page.

        Args:
            identifier: The center: a name, designation or object id.
            radius: The cone's radius: a number and `arcsec`, `arcmin` or `deg`. At most 1 deg.
                Text with a unit, or an Astropy Quantity (arcsec, arcmin, deg).
            limit: Objects per page.
            cursor: The previous page's `metadata.page.next_cursor`, to get the next page. Leave
                it out for the first page.
        """
        return self._client._paged(
            "listObjectsAround",
            path={"identifier": identifier},
            query={"radius": radius, "limit": limit, "cursor": cursor},
        )

    async def classifications(self, identifier: str) -> ClassificationsResponse:
        """List every type SIMBAD assigns an object.

        `GET /objects/{identifier}/classifications`

        Args:
        """
        return cast(ClassificationsResponse, await self._client._call(
            "listClassifications",
            path={"identifier": identifier},
        ))

    async def exoplanet_candidates(self, identifier: str) -> ObjectExoplanetCandidatesResponse:
        """List the Gaia DR4 exoplanet candidates an object hosts.

        `GET /objects/{identifier}/exoplanet-candidates`

        Args:
            identifier: The host: a name, designation or object id.
        """
        return cast(ObjectExoplanetCandidatesResponse, await self._client._call(
            "listObjectExoplanetCandidates",
            path={"identifier": identifier},
        ))


class AsyncSkyResource:
    """Searches by position: `/sky`."""

    def __init__(self, client: _AsyncCaller) -> None:
        self._client = client

    def nearby(
        self,
        *,
        ra: float,
        dec: float,
        distance: QuantityLike,
        radius: QuantityLike,
        has_planets: Literal[True] | None = None,
        limit: int | None = None,
        cursor: str | None = None,
    ) -> AsyncPaged[PointNearbyResponse, NearbyStar]:
        """List stars near a point in space.

        `GET /sky/nearby`

        Returns the first page. Iterate it for every result, page after page.

        Args:
            ra: Right ascension, ICRS, in decimal degrees: 0 up to 360.
            dec: Declination, ICRS, in decimal degrees: -90 to 90.
            distance: The point's distance from the Sun: a number and a unit, `pc` or `ly`. At
                most 1000 pc. Text with a unit, or an Astropy Quantity (pc, ly).
            radius: How far to search: a number and a unit, `pc` or `ly`. At most 100 pc. Text
                with a unit, or an Astropy Quantity (pc, ly).
            has_planets: With `true`, only stars the NASA Exoplanet Archive lists planets for.
                Leave it out for every star.
            limit: Stars per page.
            cursor: The previous page's `metadata.page.next_cursor`, to get the next page. Leave
                it out for the first page.
        """
        return self._client._paged(
            "listStarsNearPoint",
            query={"ra": ra, "dec": dec, "distance": distance, "radius": radius, "has_planets": has_planets, "limit": limit, "cursor": cursor},
        )

    def cone(
        self,
        *,
        ra: float,
        dec: float,
        radius: QuantityLike,
        limit: int | None = None,
        cursor: str | None = None,
    ) -> AsyncPaged[SkyConeResponse, ConeMatch]:
        """List objects within an angle of a position.

        `GET /sky/cone`

        Returns the first page. Iterate it for every result, page after page.

        Args:
            ra: Right ascension, ICRS, in decimal degrees: 0 up to 360.
            dec: Declination, ICRS, in decimal degrees: -90 to 90.
            radius: The cone's radius: a number and `arcsec`, `arcmin` or `deg`. At most 1 deg.
                Text with a unit, or an Astropy Quantity (arcsec, arcmin, deg).
            limit: Objects per page.
            cursor: The previous page's `metadata.page.next_cursor`, to get the next page. Leave
                it out for the first page.
        """
        return self._client._paged(
            "searchCone",
            query={"ra": ra, "dec": dec, "radius": radius, "limit": limit, "cursor": cursor},
        )

    async def match(
        self,
        *,
        positions: Sequence[MatchPosition],
        radius: QuantityLike,
        limit: int | None = None,
    ) -> MatchResponse:
        """Cross-match positions.

        `POST /sky/match`

        Args:
            radius: How far from each position to look: a number and `arcsec`, `arcmin` or
                `deg`, at most 60 arcsec. Text with a unit, or an Astropy Quantity (arcsec, arcmin,
                deg).
            limit: How many objects to give for each position, nearest first, at most 50. 5 when
                left out. `total` counts them all.
        """
        return cast(MatchResponse, await self._client._call(
            "matchPositions",
            body={"positions": positions, "radius": radius, "limit": limit},
        ))


class AsyncStarsResource:
    """The nearby-stars table and the brightest stars: `/stars`."""

    def __init__(self, client: _AsyncCaller) -> None:
        self._client = client

    def search(
        self,
        *,
        distance_min: QuantityLike | None = None,
        distance_max: QuantityLike | None = None,
        g_mag_min: QuantityLike | None = None,
        g_mag_max: QuantityLike | None = None,
        absolute_g_mag_min: QuantityLike | None = None,
        absolute_g_mag_max: QuantityLike | None = None,
        bp_rp_min: QuantityLike | None = None,
        bp_rp_max: QuantityLike | None = None,
        parallax_over_error_min: float | None = None,
        has_planets: Literal[True] | None = None,
        sort: Literal["distance", "g_mag", "absolute_g_mag", "bp_rp"] | None = None,
        order: Literal["asc", "desc"] | None = None,
        limit: int | None = None,
        cursor: str | None = None,
    ) -> AsyncPaged[StarSearchResponse, Star]:
        """Search nearby stars.

        `GET /stars`

        Returns the first page. Iterate it for every result, page after page.

        Args:
            distance_min: Nearest distance from the Sun, `1000 / parallax`. Written as a number
                and a unit: `pc` or `ly`. Text with a unit, or an Astropy Quantity (pc, ly).
            distance_max: Farthest distance from the Sun, `1000 / parallax`. Written as a number
                and a unit: `pc` or `ly`. Text with a unit, or an Astropy Quantity (pc, ly).
            g_mag_min: Lower bound on apparent Gaia G (`photometry.g_mag`): leaves out the stars
                brighter than it. Written as a number, which may be negative, and the unit `mag`.
                Text with a unit, or an Astropy Quantity (mag).
            g_mag_max: Upper bound on apparent Gaia G: leaves out the stars fainter than it, so
                `6 mag` keeps the stars at least as bright as G = 6. Written as a number, which may
                be negative, and the unit `mag`. Text with a unit, or an Astropy Quantity (mag).
            absolute_g_mag_min: Lower bound on the derived absolute G magnitude
                (`photometry.absolute_g_mag`): leaves out the stars more luminous than it. Written
                as a number, which may be negative, and the unit `mag`. Text with a unit, or an
                Astropy Quantity (mag).
            absolute_g_mag_max: Upper bound on the derived absolute G magnitude: leaves out the
                stars less luminous than it. The Sun's is about 4.7. Written as a number, which may
                be negative, and the unit `mag`. Text with a unit, or an Astropy Quantity (mag).
            bp_rp_min: Lower bound on the derived color BP - RP (`photometry.bp_rp`): leaves out
                the stars bluer than it. Written as a number, which may be negative, and the unit
                `mag`. Text with a unit, or an Astropy Quantity (mag).
            bp_rp_max: Upper bound on the derived color BP - RP: leaves out the stars redder
                than it. The Sun's is about 0.82. Written as a number, which may be negative, and
                the unit `mag`. Text with a unit, or an Astropy Quantity (mag).
            parallax_over_error_min: Only stars whose parallax is at least this many times its
                error (`parallax / sigma_parallax`), a plain number. `10` keeps parallaxes known to
                10%, for which `1000 / parallax` is close to unbiased and the parallax adds at most
                about 0.22 mag to the absolute magnitude's uncertainty. The Sun, with no parallax
                but an exact distance, always passes. Left out, no star is excluded for its
                parallax.
            has_planets: With `true`, only stars the NASA Exoplanet Archive lists planets for.
                Leave it out for every star.
            sort: The order: `distance` from the Sun, `g_mag` (apparent G), `absolute_g_mag`, or
                `bp_rp`. Ties are broken by catalog and row.
            order: `asc` smallest value first: nearest, brightest or bluest. `desc` largest
                first. Stars without the value still come last.
            limit: Stars per page.
            cursor: The previous page's `metadata.page.next_cursor`, to get the next page.
                Repeat the same filters, sort and order with it. Leave it out for the first page.
        """
        return self._client._paged(
            "searchStars",
            query={"distance_min": distance_min, "distance_max": distance_max, "g_mag_min": g_mag_min, "g_mag_max": g_mag_max, "absolute_g_mag_min": absolute_g_mag_min, "absolute_g_mag_max": absolute_g_mag_max, "bp_rp_min": bp_rp_min, "bp_rp_max": bp_rp_max, "parallax_over_error_min": parallax_over_error_min, "has_planets": has_planets, "sort": sort, "order": order, "limit": limit, "cursor": cursor},
        )

    def bright(
        self,
        *,
        hp_mag_max: QuantityLike | None = None,
        limit: int | None = None,
        cursor: str | None = None,
    ) -> AsyncPaged[BrightStarsResponse, BrightStar]:
        """List the brightest stars.

        `GET /stars/bright`

        Returns the first page. Iterate it for every result, page after page.

        Args:
            hp_mag_max: Upper bound on the Hipparcos magnitude Hp: leaves out the stars fainter
                than it. A number, which may be negative, and the unit `mag`. Left out, every
                Hipparcos star is listed. Text with a unit, or an Astropy Quantity (mag).
            limit: Stars per page.
            cursor: The previous page's `metadata.page.next_cursor`, to get the next page.
                Repeat the same `hp_mag_max` with it. Leave it out for the first page.
        """
        return self._client._paged(
            "listBrightStars",
            query={"hp_mag_max": hp_mag_max, "limit": limit, "cursor": cursor},
        )

    async def all(self) -> bytes:
        """Every nearby star, as Apache Arrow.

        `GET /stars/all`
        """
        return cast(bytes, await self._client._call("allStars"))


class AsyncExoplanetsResource:
    """The NASA Exoplanet Archive's planets and Gaia DR4's exoplanet candidates: `/exoplanets`."""

    def __init__(self, client: _AsyncCaller) -> None:
        self._client = client

    def search(
        self,
        *,
        distance_min: QuantityLike | None = None,
        distance_max: QuantityLike | None = None,
        host_distance_min: QuantityLike | None = None,
        host_distance_max: QuantityLike | None = None,
        radius_min: QuantityLike | None = None,
        radius_max: QuantityLike | None = None,
        mass_min: QuantityLike | None = None,
        mass_max: QuantityLike | None = None,
        mass_basis: Sequence[Literal["mass_radius_relation", "msini", "mass"]] | None = None,
        orbital_period_min: QuantityLike | None = None,
        orbital_period_max: QuantityLike | None = None,
        equilibrium_temperature_min: QuantityLike | None = None,
        equilibrium_temperature_max: QuantityLike | None = None,
        insolation_flux_min: QuantityLike | None = None,
        insolation_flux_max: QuantityLike | None = None,
        discovery_method: Sequence[Literal["orbital_brightness_modulation", "pulsation_timing_variations", "transit_timing_variations", "eclipse_timing_variations", "radial_velocity", "disk_kinematics", "pulsar_timing", "microlensing", "astrometry", "transit", "imaging"]] | None = None,
        discovery_year_min: int | None = None,
        discovery_year_max: int | None = None,
        calculated: Literal["include", "exclude"] | None = None,
        sort: Literal["distance", "name", "radius", "mass", "orbital_period", "equilibrium_temperature", "insolation_flux", "discovery_year", "host_distance"] | None = None,
        order: Literal["asc", "desc"] | None = None,
        limit: int | None = None,
        cursor: str | None = None,
    ) -> AsyncPaged[ExoplanetSearchResponse, Exoplanet]:
        """Search exoplanets.

        `GET /exoplanets`

        Returns the first page. Iterate it for every result, page after page.

        Args:
            distance_min: Nearest system distance from the Sun (`sy_dist`). A number and a unit:
                `pc` or `ly`. Text with a unit, or an Astropy Quantity (pc, ly).
            distance_max: Farthest system distance from the Sun (`sy_dist`). A number and a
                unit: `pc` or `ly`. Text with a unit, or an Astropy Quantity (pc, ly).
            host_distance_min: Nearest derived distance of the host from the Sun
                (`host_distance`, see Two distances above). A number and a unit: `pc` or `ly`. Text
                with a unit, or an Astropy Quantity (pc, ly).
            host_distance_max: Farthest derived distance of the host from the Sun
                (`host_distance`, see Two distances above). A number and a unit: `pc` or `ly`. Text
                with a unit, or an Astropy Quantity (pc, ly).
            radius_min: Smallest planet radius (`pl_rade`). A number and a unit: `R_earth` or
                `R_jup`. Text with a unit, or an Astropy Quantity (R_earth, R_jup).
            radius_max: Largest planet radius (`pl_rade`). A number and a unit: `R_earth` or
                `R_jup`. Text with a unit, or an Astropy Quantity (R_earth, R_jup).
            mass_min: Smallest planet mass (`pl_bmasse`, see Mass above). A number and a unit:
                `M_earth` or `M_jup`. Text with a unit, or an Astropy Quantity (M_earth, M_jup).
            mass_max: Largest planet mass (`pl_bmasse`, see Mass above). A number and a unit:
                `M_earth` or `M_jup`. Text with a unit, or an Astropy Quantity (M_earth, M_jup).
            mass_basis: Only planets whose mass is of these kinds, comma-separated: `mass` a
                true mass (the archive's `Mass`, or `Msin(i)/sin(i)`: M sin i divided by a
                separately measured sin i), `msini` a minimum mass M sin i, `mass_radius_relation` a
                mass the archive calculated from the radius. Planets with no mass are left out.
            orbital_period_min: Shortest orbital period (`pl_orbper`). A number and a unit: `d`,
                `h` or `yr`. `yr` is a Julian year, 365.25 days. Text with a unit, or an Astropy
                Quantity (d, h, yr).
            orbital_period_max: Longest orbital period (`pl_orbper`). A number and a unit: `d`,
                `h` or `yr`. `yr` is a Julian year, 365.25 days. Text with a unit, or an Astropy
                Quantity (d, h, yr).
            equilibrium_temperature_min: Lowest equilibrium temperature (`pl_eqt`). A number and
                a unit: `K`. Text with a unit, or an Astropy Quantity (K).
            equilibrium_temperature_max: Highest equilibrium temperature (`pl_eqt`). A number
                and a unit: `K`. Text with a unit, or an Astropy Quantity (K).
            insolation_flux_min: Least insolation (`pl_insol`), relative to what Earth receives.
                A number and a unit: `S_earth`. Text with a unit, or an Astropy Quantity (S_earth).
            insolation_flux_max: Most insolation (`pl_insol`), relative to what Earth receives.
                A number and a unit: `S_earth`. Text with a unit, or an Astropy Quantity (S_earth).
            discovery_method: Only planets discovered by one of these methods, comma-separated
                (`discoverymethod`, in lower case with underscores): `transit`, `radial_velocity`,
                `microlensing`, `imaging`, `transit_timing_variations`, `eclipse_timing_variations`,
                `orbital_brightness_modulation`, `pulsar_timing`, `astrometry`,
                `pulsation_timing_variations`, `disk_kinematics`.
            discovery_year_min: Earliest discovery year (`disc_year`).
            discovery_year_max: Latest discovery year (`disc_year`).
            calculated: With `exclude`, a value the archive calculated itself (see Calculated
                values above) never satisfies a range bound, as if the archive had none. It changes
                which planets match, not what each result contains.
            sort: The order: `distance` (`system_distance`), `host_distance` (the host's derived
                distance), `name` (the archive's name, by character code), or one of the quantities
                above, by its published value. Ties are broken by name.
            order: `asc` smallest first, `desc` largest first. Planets without a value still
                come last.
            limit: Planets per page.
            cursor: The previous page's `metadata.page.next_cursor`, to get the next page.
                Repeat the same filters and order with it. Leave it out for the first page.
        """
        return self._client._paged(
            "searchExoplanets",
            query={"distance_min": distance_min, "distance_max": distance_max, "host_distance_min": host_distance_min, "host_distance_max": host_distance_max, "radius_min": radius_min, "radius_max": radius_max, "mass_min": mass_min, "mass_max": mass_max, "mass_basis": mass_basis, "orbital_period_min": orbital_period_min, "orbital_period_max": orbital_period_max, "equilibrium_temperature_min": equilibrium_temperature_min, "equilibrium_temperature_max": equilibrium_temperature_max, "insolation_flux_min": insolation_flux_min, "insolation_flux_max": insolation_flux_max, "discovery_method": discovery_method, "discovery_year_min": discovery_year_min, "discovery_year_max": discovery_year_max, "calculated": calculated, "sort": sort, "order": order, "limit": limit, "cursor": cursor},
        )

    def candidates(
        self,
        *,
        method: Sequence[Literal["radial_velocity", "astrometry", "transit"]] | None = None,
        flagged: Literal["include", "exclude"] | None = None,
        confirmed: Literal["include", "exclude", "only"] | None = None,
        distance_max: QuantityLike | None = None,
        sort: Literal["id", "distance"] | None = None,
        order: Literal["asc", "desc"] | None = None,
        limit: int | None = None,
        cursor: str | None = None,
    ) -> AsyncPaged[ExoplanetCandidateSearchResponse, ExoplanetCandidate]:
        """Search Gaia DR4 exoplanet candidates.

        `GET /exoplanets/candidates`

        Returns the first page. Iterate it for every result, page after page.

        Args:
            method: Only candidates found by one of these methods, comma-separated: `astrometry`
                (Gaia-ASOI), `transit` (Gaia-TROI), `radial_velocity` (Gaia-RVOI).
            flagged: With `exclude`, candidates ESA's comments flag (see `flags`: false
                positives, and those it wants reviewed) are left out.
            confirmed: `only` the candidates since confirmed (`confirmed_as`, such as Gaia-4),
                `exclude` the others.
            distance_max: Farthest host distance (see Distance above). A number and a unit: `pc`
                or `ly`. Text with a unit, or an Astropy Quantity (pc, ly).
            sort: The order: `id`, ESA's candidate id by character code (by method, then
                number), or `distance`. Ties are broken by id.
            order: `asc` smallest first, `desc` largest first. Candidates without a distance
                still come last.
            limit: Candidates per page.
            cursor: The previous page's `metadata.page.next_cursor`, to get the next page.
                Repeat the same filters and order with it. Leave it out for the first page.
        """
        return self._client._paged(
            "searchExoplanetCandidates",
            query={"method": method, "flagged": flagged, "confirmed": confirmed, "distance_max": distance_max, "sort": sort, "order": order, "limit": limit, "cursor": cursor},
        )

    async def candidate(self, id: str) -> ExoplanetCandidateResponse:
        """Look up a Gaia DR4 exoplanet candidate.

        `GET /exoplanets/candidates/{id}`

        Args:
            id: The candidate id.
        """
        return cast(ExoplanetCandidateResponse, await self._client._call(
            "getExoplanetCandidate",
            path={"id": id},
        ))

    async def all(self) -> bytes:
        """Every exoplanet, as Apache Arrow.

        `GET /exoplanets/all`
        """
        return cast(bytes, await self._client._call("allExoplanets"))


class AsyncCatalogsResource:
    """The catalogs behind every value, their releases and rows: `/catalogs`."""

    def __init__(self, client: _AsyncCaller) -> None:
        self._client = client

    async def list(self) -> CatalogsResponse:
        """List the hosted catalogs.

        `GET /catalogs`
        """
        return cast(CatalogsResponse, await self._client._call("listCatalogs"))

    async def get(self, id: str) -> CatalogResponse:
        """Look up a catalog.

        `GET /catalogs/{id}`

        Args:
            id: The catalog id, as `GET /catalogs` and `source.catalog` give it.
        """
        return cast(CatalogResponse, await self._client._call("getCatalog", path={"id": id}))

    async def record(self, id: str, key: str) -> CatalogRowResponse:
        """Look up a catalog record.

        `GET /catalogs/{id}/records/{key}`

        Args:
            id: The catalog id, as `source.catalog` gives it.
            key: The record key, as `source.record` gives it.
        """
        return cast(CatalogRowResponse, await self._client._call(
            "getCatalogRecord",
            path={"id": id, "key": key},
        ))

    def cone(
        self,
        id: str,
        *,
        ra: float,
        dec: float,
        radius: QuantityLike,
        g_mag_min: QuantityLike | None = None,
        g_mag_max: QuantityLike | None = None,
        parallax_min: QuantityLike | None = None,
        parallax_max: QuantityLike | None = None,
        parallax_over_error_min: float | None = None,
        limit: int | None = None,
        cursor: str | None = None,
    ) -> AsyncPaged[CatalogConeResponse, CatalogConeRow]:
        """Search a catalog's rows by position.

        `GET /catalogs/{id}/cone`

        Returns the first page. Iterate it for every result, page after page.

        Args:
            id: The catalog: so far only `gaia-dr3`.
            ra: Right ascension of the center, ICRS decimal degrees.
            dec: Declination of the center, ICRS decimal degrees.
            radius: The cone's radius: a number and `arcsec`, `arcmin` or `deg`, at most 1 deg.
                Text with a unit, or an Astropy Quantity (arcsec, arcmin, deg).
            g_mag_min: Lower bound on G (`phot_g_mean_mag`): leaves out the sources brighter
                than it. Written as a number, which may be negative, and the unit `mag`. Text with a
                unit, or an Astropy Quantity (mag).
            g_mag_max: Upper bound on G: leaves out the sources fainter than it. Written as a
                number, which may be negative, and the unit `mag`. Text with a unit, or an Astropy
                Quantity (mag).
            parallax_min: Lower bound on `parallax`: `1 mas` keeps the sources nearer than about
                1 kpc. A parallax is noisy, and can be negative; pair it with
                `parallax_over_error_min`. Written as a number and a unit: `mas` or `arcsec`. Text
                with a unit, or an Astropy Quantity (mas, arcsec).
            parallax_max: Upper bound on `parallax`. Written as a number and a unit: `mas` or
                `arcsec`. Text with a unit, or an Astropy Quantity (mas, arcsec).
            parallax_over_error_min: Only sources whose parallax is at least this many times its
                error (`parallax / parallax_error`), a plain number. `5` keeps parallaxes known to
                20%.
            limit: The most rows a page holds, at most 1000. 100 when left out.
            cursor: The previous page's `metadata.page.next_cursor`, to get the next page. Leave
                it out for the first page.
        """
        return self._client._paged(
            "catalogCone",
            path={"id": id},
            query={"ra": ra, "dec": dec, "radius": radius, "g_mag_min": g_mag_min, "g_mag_max": g_mag_max, "parallax_min": parallax_min, "parallax_max": parallax_max, "parallax_over_error_min": parallax_over_error_min, "limit": limit, "cursor": cursor},
        )


class AsyncTypesResource:
    """Canonical types and SIMBAD's: `/types`."""

    def __init__(self, client: _AsyncCaller) -> None:
        self._client = client

    async def list(self) -> TypesResponse:
        """List the object types.

        `GET /types`
        """
        return cast(TypesResponse, await self._client._call("listTypes"))

    async def get(self, otype: str) -> TypeResponse:
        """Look up a SIMBAD object type.

        `GET /types/{otype}`

        Args:
            otype: A SIMBAD type code, as `otype` gives it.
        """
        return cast(TypeResponse, await self._client._call("getType", path={"otype": otype}))


class AsyncNamesResource:
    """Name completion: `/names`."""

    def __init__(self, client: _AsyncCaller) -> None:
        self._client = client

    async def complete(self, *, q: str, limit: int | None = None) -> NamesResponse:
        """Complete a name as it is typed.

        `GET /names`

        Args:
            q: What has been typed so far.
            limit: How many names to give, at most 20. 8 when left out.
        """
        return cast(NamesResponse, await self._client._call(
            "completeNames",
            query={"q": q, "limit": limit},
        ))


class AsyncAccountResource:
    """The account a key belongs to: `/account`. Not counted toward the quota."""

    def __init__(self, client: _AsyncCaller) -> None:
        self._client = client

    async def get(self) -> AccountResponse:
        """Get the account, its quota and its usage.

        `GET /account`
        """
        return cast(AccountResponse, await self._client._call("getAccount"))


class AsyncApiKeysResource:
    """A key's own usage, and revoking it: `/api-keys`. Keys are made on the website."""

    def __init__(self, client: _AsyncCaller) -> None:
        self._client = client

    async def get(self, id: str) -> ApiKeyResponse:
        """Look up an API key and its usage.

        `GET /api-keys/{id}`

        Args:
            id: The key's id, as `POST /api-keys` returns it.
        """
        return cast(ApiKeyResponse, await self._client._call("getApiKey", path={"id": id}))

    async def revoke(self, id: str) -> RevokedApiKeyResponse:
        """Revoke an API key.

        `DELETE /api-keys/{id}`

        Args:
            id: The key's id, as `POST /api-keys` returns it.
        """
        return cast(RevokedApiKeyResponse, await self._client._call(
            "revokeApiKey",
            path={"id": id},
        ))


class Resources:
    """The API's routes, as methods: `objects.get(...)` is GET /objects/{identifier}."""

    objects: ObjectsResource
    sky: SkyResource
    stars: StarsResource
    exoplanets: ExoplanetsResource
    catalogs: CatalogsResource
    types: TypesResource
    names: NamesResource
    account: AccountResource
    api_keys: ApiKeysResource

    def _attach_resources(self, client: _SyncCaller) -> None:
        self.objects = ObjectsResource(client)
        self.sky = SkyResource(client)
        self.stars = StarsResource(client)
        self.exoplanets = ExoplanetsResource(client)
        self.catalogs = CatalogsResource(client)
        self.types = TypesResource(client)
        self.names = NamesResource(client)
        self.account = AccountResource(client)
        self.api_keys = ApiKeysResource(client)


class AsyncResources:
    """The API's routes, as coroutines: `objects.get(...)` is GET /objects/{identifier}."""

    objects: AsyncObjectsResource
    sky: AsyncSkyResource
    stars: AsyncStarsResource
    exoplanets: AsyncExoplanetsResource
    catalogs: AsyncCatalogsResource
    types: AsyncTypesResource
    names: AsyncNamesResource
    account: AsyncAccountResource
    api_keys: AsyncApiKeysResource

    def _attach_resources(self, client: _AsyncCaller) -> None:
        self.objects = AsyncObjectsResource(client)
        self.sky = AsyncSkyResource(client)
        self.stars = AsyncStarsResource(client)
        self.exoplanets = AsyncExoplanetsResource(client)
        self.catalogs = AsyncCatalogsResource(client)
        self.types = AsyncTypesResource(client)
        self.names = AsyncNamesResource(client)
        self.account = AsyncAccountResource(client)
        self.api_keys = AsyncApiKeysResource(client)
