"""Paged lists: a page as the API sends it, and every result across the pages, following
`metadata.page.next_cursor` with the same query until the last."""

from __future__ import annotations

from collections.abc import AsyncIterator, Awaitable, Callable, Generator, Iterator
from typing import Any, Generic, TypeVar, cast

#: A page as the API sends it, such as StarSearchResponse.
R = TypeVar("R")
#: One result of the list, such as Star.
T = TypeVar("T")


def _cursor(response: Any) -> str | None:
    return cast("str | None", response["metadata"]["page"]["next_cursor"])


class Page(Generic[R, T]):
    """The first page of a list, from a sync client. Iterate it for every result:

    ```python
    page = astro.stars.search(distance_max="10 pc")
    page.response["metadata"]["page"]["total"]  # the page as the API sent it
    for star in astro.stars.search(distance_max="10 pc"):  # every star, page after page
        ...
    ```
    """

    #: The page as the API sent it.
    response: R

    def __init__(self, response: R, fetch: Callable[[str], R]) -> None:
        self.response = response
        self._fetch = fetch

    @property
    def data(self) -> list[T]:
        """This page's results."""
        return cast("list[T]", cast(Any, self.response)["data"])

    @property
    def total(self) -> int | None:
        """How many results there are across the pages, where the API counts them."""
        return cast("int | None", cast(Any, self.response)["metadata"]["page"].get("total"))

    @property
    def next_cursor(self) -> str | None:
        """The cursor of the next page; None on the last."""
        return _cursor(self.response)

    def pages(self) -> Iterator[R]:
        """Every page in turn, this one first."""
        response = self.response
        yield response
        while (cursor := _cursor(response)) is not None:
            response = self._fetch(cursor)
            yield response

    def __iter__(self) -> Iterator[T]:
        for response in self.pages():
            yield from cast("list[T]", cast(Any, response)["data"])

    def __repr__(self) -> str:
        return f"<Page of {len(self.data)}, total {self.total}, next_cursor {self.next_cursor!r}>"


class AsyncPage(Generic[R, T]):
    """A page of a list, from an async client: what awaiting an AsyncPaged gives."""

    #: The page as the API sent it.
    response: R

    def __init__(self, response: R, fetch: Callable[[str], Awaitable[R]]) -> None:
        self.response = response
        self._fetch = fetch

    @property
    def data(self) -> list[T]:
        """This page's results."""
        return cast("list[T]", cast(Any, self.response)["data"])

    @property
    def total(self) -> int | None:
        """How many results there are across the pages, where the API counts them."""
        return cast("int | None", cast(Any, self.response)["metadata"]["page"].get("total"))

    @property
    def next_cursor(self) -> str | None:
        """The cursor of the next page; None on the last."""
        return _cursor(self.response)

    async def pages(self) -> AsyncIterator[R]:
        """Every page in turn, this one first."""
        response = self.response
        yield response
        while (cursor := _cursor(response)) is not None:
            response = await self._fetch(cursor)
            yield response

    async def __aiter__(self) -> AsyncIterator[T]:
        async for response in self.pages():
            for item in cast("list[T]", cast(Any, response)["data"]):
                yield item

    def __repr__(self) -> str:
        return f"<AsyncPage of {len(self.data)}, total {self.total}, next_cursor {self.next_cursor!r}>"


class AsyncPaged(Generic[R, T]):
    """A request for a paged list, from an async client. Await it for the first page, or
    iterate it for every result:

    ```python
    page = await astro.stars.search(distance_max="10 pc")
    async for star in astro.stars.search(distance_max="10 pc"):
        ...
    ```

    Nothing is sent until it is awaited or iterated, and the first page is asked for once.
    """

    def __init__(self, fetch: Callable[[str | None], Awaitable[R]]) -> None:
        self._fetch = fetch
        self._first: AsyncPage[R, T] | None = None

    async def _first_page(self) -> AsyncPage[R, T]:
        if self._first is None:
            self._first = AsyncPage(await self._fetch(None), self._fetch)
        return self._first

    def __await__(self) -> Generator[Any, None, AsyncPage[R, T]]:
        return self._first_page().__await__()

    async def pages(self) -> AsyncIterator[R]:
        """Every page in turn, the first included."""
        async for response in (await self._first_page()).pages():
            yield response

    async def __aiter__(self) -> AsyncIterator[T]:
        async for item in await self._first_page():
            yield item
