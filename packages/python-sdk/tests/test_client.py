"""The sync client against a fake API: what it sends, and what it makes of the answers."""

from __future__ import annotations

from datetime import datetime, timezone
from urllib.parse import parse_qs, urlsplit

import astropy.units as u
import httpx
import pytest
from fake import BASE, TEST_KEY, Reply, error, fake_client, page

from arcosmos import (
    AmbiguousIdentifierError,
    Arcosmos,
    ArcosmosConnectionError,
    ArcosmosError,
    InternalError,
    Measured,
    NotFoundError,
    Page,
    Quota,
    QuotaExceededError,
    Symmetric,
    UnavailableError,
    __version__,
)
from arcosmos.types import MatchPosition


def radius_of(url: str) -> str:
    return parse_qs(urlsplit(url).query)["radius"][0]


class TestRequests:
    def test_sends_the_key_and_asks_for_json(self) -> None:
        astro, sent = fake_client([Reply({"data": {}})])
        astro.objects.get("Vega")
        assert [(s.method, s.url, s.headers, s.body) for s in sent] == [
            (
                "GET",
                f"{BASE}/objects/Vega",
                {
                    "authorization": f"Bearer {TEST_KEY}",
                    "accept": "application/json",
                    "user-agent": f"arcosmos-python/{__version__}",
                },
                None,
            )
        ]

    def test_encodes_path_parameters(self) -> None:
        astro, sent = fake_client([Reply({}), Reply({}), Reply({})])
        astro.objects.get("alf Cen A")
        astro.objects.distance("V* MU Cep", "* mu. Cep")
        astro.catalogs.record("gaia-dr3", "5853498713190525696")
        assert [s.url for s in sent] == [
            f"{BASE}/objects/alf%20Cen%20A",
            f"{BASE}/objects/V*%20MU%20Cep/distance/*%20mu.%20Cep",
            f"{BASE}/catalogs/gaia-dr3/records/5853498713190525696",
        ]

    def test_encodes_what_a_path_would_read_as_its_own(self) -> None:
        astro, sent = fake_client([Reply({}), Reply({})])
        astro.types.get("LP?")
        astro.objects.get("A/B #1")
        assert [s.url for s in sent] == [f"{BASE}/types/LP%3F", f"{BASE}/objects/A%2FB%20%231"]

    def test_writes_the_query_as_the_api_reads_it(self) -> None:
        astro, sent = fake_client([page([], None)])
        astro.objects.nearby("Sun", radius="10 ly", has_planets=True, limit=50)
        assert sent[0].url == f"{BASE}/objects/Sun/nearby?radius=10%20ly&has_planets=true&limit=50"

    def test_leaves_out_what_is_none(self) -> None:
        astro, sent = fake_client([page([], None)])
        astro.stars.search(distance_max="5 pc", g_mag_max=None)
        assert sent[0].url == f"{BASE}/stars?distance_max=5%20pc"

    def test_writes_numbers_in_full_never_in_exponent_form(self) -> None:
        astro, sent = fake_client([page([], None)])
        astro.sky.cone(ra=1e-7, dec=-0.000001, radius="1 arcsec")
        assert sent[0].url == f"{BASE}/sky/cone?ra=0.0000001&dec=-0.000001&radius=1%20arcsec"

    def test_joins_lists_with_commas(self) -> None:
        astro, sent = fake_client([page([], None)])
        astro.exoplanets.search(discovery_method=["transit", "radial_velocity"])
        assert sent[0].url == f"{BASE}/exoplanets?discovery_method=transit%2Cradial_velocity"

    def test_sends_a_quantity_in_its_own_unit_when_the_parameter_takes_it_else_converts_it(self) -> None:
        astro, sent = fake_client([page([], None), page([], None), page([], None)])
        astro.objects.nearby("Sun", radius=3 * u.pc)
        astro.objects.nearby("Sun", radius=0.01 * u.kpc)
        astro.sky.cone(ra=10, dec=20, radius=0.5 * u.arcmin)
        converted = f"{float((0.01 * u.kpc).to(u.pc).value)!r} pc"
        assert float(converted.split()[0]) == pytest.approx(10, rel=1e-12)
        assert [radius_of(s.url) for s in sent] == ["3.0 pc", converted, "0.5 arcmin"]

    def test_refuses_a_quantity_of_another_kind(self) -> None:
        astro, sent = fake_client([])
        with pytest.raises(u.UnitConversionError):
            astro.objects.nearby("Sun", radius=3 * u.arcsec)
        assert sent == []

    def test_refuses_a_measurement_with_an_uncertainty_as_a_bound(self) -> None:
        astro, sent = fake_client([])
        radius = Measured(3 * u.pc, Symmetric(0.1 * u.pc))
        with pytest.raises(TypeError, match="bound"):
            astro.objects.nearby("Sun", radius=radius)
        assert sent == []

    def test_refuses_a_query_parameter_the_route_does_not_take(self) -> None:
        astro, _ = fake_client([])
        with pytest.raises(TypeError, match="distance_maximum"):
            astro.stars.search(distance_maximum="5 pc")  # type: ignore[call-arg]
        with pytest.raises(TypeError, match="distance_maximum"):
            astro.request("searchStars", query={"distance_maximum": "5 pc"})

    def test_posts_a_body_as_json(self) -> None:
        astro, sent = fake_client([Reply({"data": [], "metadata": {}})])
        astro.objects.resolve(identifiers=["Vega", "M 31"])
        assert (sent[0].method, sent[0].url, sent[0].headers["content-type"], sent[0].body) == (
            "POST",
            f"{BASE}/objects/resolve",
            "application/json",
            '{"identifiers":["Vega","M 31"]}',
        )

    def test_writes_a_match_radius_given_as_an_angle(self) -> None:
        astro, sent = fake_client([Reply({}), Reply({})])
        positions: list[MatchPosition] = [{"ra": 10.0, "dec": 20.0}]
        astro.sky.match(positions=positions, radius=2 * u.arcsec)
        astro.sky.match(positions=positions, radius=1 * u.mas, limit=3)
        assert [s.json for s in sent] == [
            {"positions": positions, "radius": "2.0 arcsec"},
            {"positions": positions, "radius": "0.001 arcsec", "limit": 3},
        ]

    def test_returns_the_arrow_stream_as_bytes(self) -> None:
        astro, sent = fake_client([Reply(text="ARROW1")])
        assert astro.stars.all() == b"ARROW1"
        assert sent[0].headers["accept"] == "application/vnd.apache.arrow.stream"

    def test_reaches_any_operation_by_its_id(self) -> None:
        astro, sent = fake_client([Reply({"data": {}})])
        assert astro.request("getType", path={"otype": "LP?"}) == {"data": {}}
        assert sent[0].url == f"{BASE}/types/LP%3F"

    def test_refuses_an_operation_the_api_does_not_have(self) -> None:
        astro, _ = fake_client([])
        with pytest.raises(ValueError, match="getTypes"):
            astro.request("getTypes")

    def test_needs_every_path_parameter(self) -> None:
        astro, _ = fake_client([])
        with pytest.raises(TypeError, match="identifier"):
            astro.objects.get("")


class TestKeys:
    def test_reads_arcosmos_api_key_when_none_is_given(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setenv("ARCOSMOS_API_KEY", "arc_fromtheenvironment")
        astro, sent = fake_client([Reply({})], api_key=None)
        astro.account.get()
        assert sent[0].headers["authorization"] == "Bearer arc_fromtheenvironment"

    def test_needs_one(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setenv("ARCOSMOS_API_KEY", "")
        with pytest.raises(ValueError, match="API key"):
            Arcosmos()


class TestErrors:
    def test_raises_the_api_error_with_its_code_and_details(self) -> None:
        candidates = [{"id": "a", "canonical_name": "tau CMa"}, {"id": "b", "canonical_name": "NGC 2362"}]
        astro, _ = fake_client([error("ambiguous_identifier", "Ambiguous", {"candidates": candidates}, status=300)])
        with pytest.raises(AmbiguousIdentifierError) as caught:
            astro.objects.get("tau CMa")
        e = caught.value
        assert isinstance(e, ArcosmosError)
        assert (e.status, e.code, e.message) == (300, "ambiguous_identifier", "Ambiguous")
        assert [c["id"] for c in e.details["candidates"]] == ["a", "b"]
        assert str(e) == "Ambiguous (300 ambiguous_identifier)"

    def test_keeps_a_not_found_answers_suggestions(self) -> None:
        suggestions = [{"id": "x", "canonical_name": "Betelgeuse", "name": "Betelgeuse", "similarity": 0.6}]
        astro, _ = fake_client([error("not_found", "No object", {"suggestions": suggestions}, status=404)])
        with pytest.raises(NotFoundError) as caught:
            astro.objects.get("Betelguese")
        assert caught.value.details is not None
        assert caught.value.details["suggestions"][0]["canonical_name"] == "Betelgeuse"

    def test_names_an_answer_that_is_not_the_apis_by_its_status(self) -> None:
        astro, _ = fake_client([Reply(status=500, text="upstream connect error")])
        with pytest.raises(ArcosmosError) as caught:
            astro.types.list()
        e = caught.value
        assert type(e) is ArcosmosError
        assert (e.status, e.code, e.message, e.details) == (500, "http_500", "upstream connect error", None)

    def test_keeps_a_code_added_after_this_sdk_was_built(self) -> None:
        astro, _ = fake_client([error("brand_new", "New", {"x": 1}, status=409)])
        with pytest.raises(ArcosmosError) as caught:
            astro.types.list()
        assert (type(caught.value), caught.value.code, caught.value.details) == (ArcosmosError, "brand_new", {"x": 1})

    def test_does_not_retry_a_quota_that_is_spent(self, waits: list[float]) -> None:
        details = {"plan": "free", "limit": 10000, "used": 10000, "resets_at": "2027-01-01T00:00:00.000Z"}
        astro, sent = fake_client(
            [error("quota_exceeded", "Quota", details, status=429, headers={"retry-after": "2000000"})]
        )
        with pytest.raises(QuotaExceededError) as caught:
            astro.types.list()
        assert caught.value.details["used"] == 10000
        assert caught.value.retry_after == 2000000
        assert (len(sent), waits) == (1, [])

    def test_does_not_retry_a_server_error(self) -> None:
        astro, sent = fake_client([error("internal_error", "Oops", status=500)])
        with pytest.raises(InternalError):
            astro.types.list()
        assert len(sent) == 1


class TestRetries:
    def test_waits_out_a_rate_limit_then_tries_again(self, waits: list[float]) -> None:
        astro, sent = fake_client(
            [error("rate_limited", "Slow down", status=429, headers={"retry-after": "10"}), Reply({"data": []})]
        )
        assert astro.types.list() == {"data": []}
        assert (len(sent), waits) == (2, [10.0])

    def test_does_not_wait_out_a_rate_limit_longer_than_a_minute(self) -> None:
        astro, sent = fake_client([error("rate_limited", "Slow down", status=429, headers={"retry-after": "120"})])
        with pytest.raises(ArcosmosError, match="Slow down"):
            astro.types.list()
        assert len(sent) == 1

    def test_retries_an_unavailable_api_up_to_max_retries(self, waits: list[float]) -> None:
        unavailable = error("unavailable", "Try later", status=503)
        astro, sent = fake_client([unavailable] * 4, max_retries=2)
        with pytest.raises(UnavailableError):
            astro.types.list()
        assert len(sent) == 3
        # Backoff with jitter: about 0.5 s, then about 1 s.
        assert 0.375 <= waits[0] <= 0.625 and 0.75 <= waits[1] <= 1.25

    def test_retries_a_gateway_error_that_is_not_the_apis(self) -> None:
        astro, sent = fake_client([Reply(status=502, text="Bad gateway"), Reply({"data": []})])
        assert astro.types.list() == {"data": []}
        assert len(sent) == 2

    def test_retries_a_failed_connection_then_gives_up(self) -> None:
        astro, sent = fake_client([httpx.ConnectError, httpx.ConnectError], max_retries=1)
        with pytest.raises(ArcosmosConnectionError) as caught:
            astro.types.list()
        assert caught.value.timed_out is False
        assert len(sent) == 2

    def test_says_when_it_gave_up_at_the_timeout(self) -> None:
        astro, _ = fake_client([httpx.ReadTimeout], max_retries=0)
        with pytest.raises(ArcosmosConnectionError) as caught:
            astro.types.list()
        assert caught.value.timed_out is True

    def test_with_options_changes_a_copy(self) -> None:
        astro, sent = fake_client([httpx.ConnectError, Reply({})])
        once = astro.with_options(max_retries=0, timeout=5)
        with pytest.raises(ArcosmosConnectionError):
            once.types.list()
        assert (astro.max_retries, once.max_retries, once.timeout) == (2, 0, 5)
        astro.types.list()
        assert len(sent) == 2


class TestQuota:
    def test_is_what_the_last_counted_response_said(self) -> None:
        headers = {"x-quota-limit": "10000", "x-quota-remaining": "9876", "x-quota-reset": "2027-01-01T00:00:00.000Z"}
        astro, _ = fake_client([Reply({}, headers=headers), Reply({})])
        assert astro.quota is None
        astro.types.list()
        astro.account.get()
        assert astro.quota == Quota(10000, 9876, datetime(2027, 1, 1, tzinfo=timezone.utc))

    def test_is_shared_with_copies(self) -> None:
        headers = {"x-quota-limit": "10", "x-quota-remaining": "9", "x-quota-reset": "2027-01-01T00:00:00Z"}
        astro, _ = fake_client([Reply({}, headers=headers)])
        astro.with_options(timeout=1).types.list()
        assert astro.quota is not None and astro.quota.remaining == 9


class TestPages:
    def test_is_the_first_page(self) -> None:
        astro, sent = fake_client([page([1, 2], "c2", total=3)])
        stars = astro.stars.search(distance_max="5 pc")
        assert isinstance(stars, Page)
        assert (stars.data, stars.total, stars.next_cursor) == ([1, 2], 3, "c2")
        assert stars.response["metadata"]["page"]["next_cursor"] == "c2"
        assert len(sent) == 1

    def test_follows_the_cursor_with_the_same_query_when_iterated(self) -> None:
        astro, sent = fake_client([page([1, 2], "c2"), page([3], "c3"), page([], None)])
        assert list(astro.stars.search(distance_max="5 pc", limit=2)) == [1, 2, 3]
        assert [s.url for s in sent] == [
            f"{BASE}/stars?distance_max=5%20pc&limit=2",
            f"{BASE}/stars?distance_max=5%20pc&limit=2&cursor=c2",
            f"{BASE}/stars?distance_max=5%20pc&limit=2&cursor=c3",
        ]

    def test_gives_the_pages_themselves(self) -> None:
        astro, _ = fake_client([page(["a"], "n"), page(["b"], None)])
        assert [p["data"] for p in astro.objects.members("M 45").pages()] == [["a"], ["b"]]

    def test_reuses_the_first_page_it_already_has(self) -> None:
        astro, sent = fake_client([page([1], "n"), page([2], None)])
        stars = astro.stars.bright()
        assert list(stars) == [1, 2]
        assert len(sent) == 2
