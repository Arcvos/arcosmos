"""The async client against a fake API. It shares the sync client's request building and
error handling, so this covers what is its own: awaiting, retrying, cancelling and paging."""

from __future__ import annotations

import anyio
import httpx
import pytest
from fake import BASE, Hang, Reply, error, fake_async_client, page

from arcosmos import (
    ArcosmosConnectionError,
    AsyncPage,
    AsyncPaged,
    NotFoundError,
    QuotaExceededError,
    UnavailableError,
)

pytestmark = pytest.mark.anyio


async def test_sends_a_request_and_returns_its_json() -> None:
    astro, sent = fake_async_client([Reply({"data": {"id": "x"}})])
    assert await astro.objects.get("alf Cen A") == {"data": {"id": "x"}}
    assert [(s.method, s.url) for s in sent] == [("GET", f"{BASE}/objects/alf%20Cen%20A")]


async def test_posts_a_body() -> None:
    astro, sent = fake_async_client([Reply({"data": []})])
    await astro.objects.resolve(identifiers=["Vega"])
    assert (sent[0].method, sent[0].body) == ("POST", '{"identifiers":["Vega"]}')


async def test_reaches_any_operation_by_its_id() -> None:
    astro, sent = fake_async_client([Reply({})])
    await astro.request("getType", path={"otype": "LP?"})
    assert sent[0].url == f"{BASE}/types/LP%3F"


async def test_raises_the_api_error() -> None:
    astro, _ = fake_async_client([error("not_found", "No object", status=404)])
    with pytest.raises(NotFoundError):
        await astro.objects.get("Nothing")


async def test_does_not_retry_a_quota_that_is_spent(waits: list[float]) -> None:
    details = {"plan": "free", "limit": 1, "used": 1, "resets_at": "2027-01-01T00:00:00.000Z"}
    astro, sent = fake_async_client([error("quota_exceeded", "Quota", details, status=429)])
    with pytest.raises(QuotaExceededError):
        await astro.types.list()
    assert (len(sent), waits) == (1, [])


async def test_waits_out_a_rate_limit_then_tries_again(waits: list[float]) -> None:
    astro, sent = fake_async_client(
        [error("rate_limited", "Slow down", status=429, headers={"retry-after": "3"}), Reply({"data": []})]
    )
    assert await astro.types.list() == {"data": []}
    assert (len(sent), waits) == (2, [3.0])


async def test_retries_an_unavailable_api_up_to_max_retries() -> None:
    unavailable = error("unavailable", "Try later", status=503, headers={"retry-after": "0"})
    astro, sent = fake_async_client([unavailable] * 3, max_retries=1)
    with pytest.raises(UnavailableError):
        await astro.types.list()
    assert len(sent) == 2


async def test_retries_a_failed_connection_then_gives_up() -> None:
    astro, sent = fake_async_client([httpx.ConnectError, httpx.ConnectError], max_retries=1)
    with pytest.raises(ArcosmosConnectionError) as caught:
        await astro.types.list()
    assert caught.value.timed_out is False
    assert len(sent) == 2


async def test_stops_when_cancelled_without_retrying() -> None:
    astro, sent = fake_async_client([Hang(), Hang()])
    with anyio.move_on_after(0.05) as scope:
        await astro.types.list()
    assert scope.cancelled_caught
    assert len(sent) == 1


class TestPages:
    async def test_is_the_first_page_when_awaited_asked_for_once(self) -> None:
        astro, sent = fake_async_client([page([1, 2], "c2")])
        stars = astro.stars.search(distance_max="5 pc")
        assert isinstance(stars, AsyncPaged)
        assert sent == []
        first = await stars
        assert isinstance(first, AsyncPage)
        assert (first.data, (await stars).data, len(sent)) == ([1, 2], [1, 2], 1)

    async def test_follows_the_cursor_with_the_same_query_when_iterated(self) -> None:
        astro, sent = fake_async_client([page([1, 2], "c2"), page([3], "c3"), page([], None)])
        assert [star async for star in astro.stars.search(distance_max="5 pc", limit=2)] == [1, 2, 3]
        assert [s.url for s in sent] == [
            f"{BASE}/stars?distance_max=5%20pc&limit=2",
            f"{BASE}/stars?distance_max=5%20pc&limit=2&cursor=c2",
            f"{BASE}/stars?distance_max=5%20pc&limit=2&cursor=c3",
        ]

    async def test_gives_the_pages_themselves(self) -> None:
        astro, _ = fake_async_client([page(["a"], "n"), page(["b"], None)])
        assert [p["data"] async for p in astro.objects.members("M 45").pages()] == [["a"], ["b"]]

    async def test_reuses_the_first_page_it_already_has(self) -> None:
        astro, sent = fake_async_client([page([1], "n"), page([2], None)])
        stars = astro.stars.bright()
        await stars
        assert [s async for s in stars] == [1, 2]
        assert len(sent) == 2


async def test_closes_its_own_connection_only() -> None:
    http = httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(200, json={})))
    from arcosmos import AsyncArcosmos

    async with AsyncArcosmos(api_key="arc_x", base_url=BASE, http_client=http) as astro:
        await astro.types.list()
    assert not http.is_closed
    await http.aclose()
