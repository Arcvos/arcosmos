"""The generated modules: current with the API's OpenAPI document, and covering every operation."""

from __future__ import annotations

import inspect
import json
from typing import Any

import anyio
import pytest
from generate import DOCUMENT, PACKAGE, WEBSITE_ONLY, generate

from arcosmos import Arcosmos, AsyncArcosmos
from arcosmos._operations import OPERATIONS


def test_the_modules_are_generated_from_the_current_document() -> None:
    """packages/sdk/openapi.json is the API's document (the TypeScript SDK's test checks that).
    After it changes: `uv run python scripts/generate.py`."""
    files = generate(json.loads(DOCUMENT.read_text(encoding="utf-8")))
    for name, text in files.items():
        assert (PACKAGE / name).read_text(encoding="utf-8") == text, (
            f"src/arcosmos/{name} is out of date: run `uv run python scripts/generate.py`"
        )


def _dummy(parameter: inspect.Parameter) -> Any:
    return [] if parameter.name in ("positions", "identifiers") else "1 arcsec"


@pytest.mark.parametrize("client_class", [Arcosmos, AsyncArcosmos])
def test_the_resources_reach_every_operation_once_paged_as_the_api_pages(
    client_class: type[Arcosmos] | type[AsyncArcosmos], monkeypatch: pytest.MonkeyPatch
) -> None:
    client = client_class(api_key="arc_x")
    is_async = client_class is AsyncArcosmos
    sent: list[tuple[str, bool]] = []

    def call(operation: str, **_: object) -> None:
        sent.append((operation, False))

    async def async_call(operation: str, **_: object) -> None:
        sent.append((operation, False))

    def paged(operation: str, **_: object) -> None:
        sent.append((operation, True))

    monkeypatch.setattr(client, "_call", async_call if is_async else call)
    monkeypatch.setattr(client, "_paged", paged)

    reached: dict[str, str] = {}
    for namespace, group in vars(client).items():
        if not type(group).__name__.endswith("Resource"):
            continue
        for name, method in inspect.getmembers(group, inspect.ismethod):
            if name.startswith("_"):
                continue
            where = f"{namespace}.{name}"
            sent.clear()
            params = inspect.signature(method).parameters.values()
            args = [_dummy(p) for p in params if p.kind is p.POSITIONAL_OR_KEYWORD]
            kwargs = {p.name: _dummy(p) for p in params if p.kind is p.KEYWORD_ONLY and p.default is p.empty}
            result = method(*args, **kwargs)
            # An async method that pages returns its AsyncPaged at once; the others are coroutines.
            assert inspect.iscoroutine(result) == (is_async and not sent), where
            if inspect.iscoroutine(result):

                async def run(coroutine: Any = result) -> None:
                    await coroutine

                anyio.run(run)
            assert len(sent) == 1, f"{where} sent {sent}"
            operation, is_paged = sent[0]
            assert operation not in reached, f"{operation} is reached by {reached.get(operation)} and {where}"
            assert is_paged == OPERATIONS[operation]["paged"], f"{where} ({operation})"
            reached[operation] = where

    assert sorted(reached) == sorted(op for op in OPERATIONS if op not in WEBSITE_ONLY)
