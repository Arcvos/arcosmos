"""Writes the SDK's API-shaped modules from the API's OpenAPI document.

It reads packages/sdk/openapi.json, which the TypeScript SDK keeps equal to what the API's
source serves (its test fails when it falls behind), and writes:

- src/arcosmos/types.py: a TypedDict for every schema, as the API sends it;
- src/arcosmos/errors.py: an exception class for every error code, with its details;
- src/arcosmos/_operations.py: how the client sends each operation;
- src/arcosmos/_resources.py: the methods, sync and async, one per route.

Run from packages/python-sdk: uv run python scripts/generate.py. tests/test_generated.py fails
while any of the four is behind the document.

It covers the part of JSON Schema the document uses, which is what @hono/zod-openapi writes.
Anything else fails, so a new construct gets handled here rather than typed loosely.
"""

from __future__ import annotations

import json
import keyword
import re
import textwrap
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, NoReturn

ROOT = Path(__file__).resolve().parent.parent
DOCUMENT = ROOT.parent / "sdk" / "openapi.json"
PACKAGE = ROOT / "src" / "arcosmos"

Schema = dict[str, Any]

#: The keywords handled, plus those that only validate (the API checks them; types don't).
KEYWORDS = {
    "$ref", "type", "enum", "anyOf", "allOf", "oneOf", "discriminator", "properties", "required", "items",
    "additionalProperties", "description", "pattern", "format", "example", "default", "minimum", "maximum",
    "minLength", "maxLength", "minItems", "maxItems",
}  # fmt: skip

JSON_TYPE = "application/json"
ARROW_TYPE = "application/vnd.apache.arrow.stream"
WIDTH = 100

#: The API's resources, in the order the client lists them: attribute, class, what it holds.
NAMESPACES = [
    ("objects", "Objects", "Objects by name, designation or id, and what relates to them: `/objects`."),
    ("sky", "Sky", "Searches by position: `/sky`."),
    ("stars", "Stars", "The nearby-stars table and the brightest stars: `/stars`."),
    ("exoplanets", "Exoplanets", "The NASA Exoplanet Archive's planets and Gaia DR4's exoplanet candidates: `/exoplanets`."),
    ("catalogs", "Catalogs", "The catalogs behind every value, their releases and rows: `/catalogs`."),
    ("types", "Types", "Canonical types and SIMBAD's: `/types`."),
    ("names", "Names", "Name completion: `/names`."),
    ("account", "Account", "The account a key belongs to: `/account`. Not counted toward the quota."),
    ("api_keys", "ApiKeys", "A key's own usage, and revoking it: `/api-keys`. Keys are made on the website."),
]

#: Each operation's method, as the TypeScript SDK names it. A new operation fails until it is
#: listed here or in WEBSITE_ONLY.
METHODS = {
    "getObject": ("objects", "get"),
    "listPlanets": ("objects", "planets"),
    "listNearbyStars": ("objects", "nearby"),
    "getDistance": ("objects", "distance"),
    "resolveIdentifiers": ("objects", "resolve"),
    "listMembers": ("objects", "members"),
    "listParents": ("objects", "parents"),
    "listSolutions": ("objects", "solutions"),
    "getSystem": ("objects", "system"),
    "listObjectsAround": ("objects", "cone"),
    "listClassifications": ("objects", "classifications"),
    "listObjectExoplanetCandidates": ("objects", "exoplanet_candidates"),
    "listStarsNearPoint": ("sky", "nearby"),
    "searchCone": ("sky", "cone"),
    "matchPositions": ("sky", "match"),
    "searchStars": ("stars", "search"),
    "listBrightStars": ("stars", "bright"),
    "allStars": ("stars", "all"),
    "searchExoplanets": ("exoplanets", "search"),
    "searchExoplanetCandidates": ("exoplanets", "candidates"),
    "getExoplanetCandidate": ("exoplanets", "candidate"),
    "allExoplanets": ("exoplanets", "all"),
    "listCatalogs": ("catalogs", "list"),
    "getCatalog": ("catalogs", "get"),
    "getCatalogRecord": ("catalogs", "record"),
    "catalogCone": ("catalogs", "cone"),
    "listTypes": ("types", "list"),
    "getType": ("types", "get"),
    "completeNames": ("names", "complete"),
    "getAccount": ("account", "get"),
    "getApiKey": ("api_keys", "get"),
    "revokeApiKey": ("api_keys", "revoke"),
}

#: Operations that need a signed-in person on the website (its key and session), not a key.
#: They have no method; `request()` still reaches them by operationId.
WEBSITE_ONLY = {"createApiKey", "listApiKeys"}

#: The patterns of a plain number (ra, dec, parallax_over_error_min), signed or not.
NUMBER_PATTERNS = {r"^\s*[-+]?(\d+(\.\d*)?|\.\d+)\s*$", r"^\s*(\d+(\.\d*)?|\.\d+)\s*$"}


class GenerateError(Exception):
    pass


def fail(where: str, message: str) -> NoReturn:
    raise GenerateError(f"{where}: {message}")


def lit(value: Any) -> str:
    """A Python literal: strings double-quoted, as JSON writes them."""
    return json.dumps(value, ensure_ascii=False)


def ref_name(ref: str, where: str) -> str:
    match = re.fullmatch(r"#/components/schemas/(.+)", ref)
    return match.group(1) if match else fail(where, f"can't follow {ref}")


def camel(name: str) -> str:
    return "".join(part[:1].upper() + part[1:] for part in re.split(r"[_\W]+", name) if part)


def singular(name: str) -> str:
    if name.endswith("ies"):
        return name[:-3] + "y"
    if name.endswith("s") and not name.endswith("ss"):
        return name[:-1]
    return name + "Item"


def docstring(text: str | None, indent: str) -> str:
    """A docstring holding text, wrapped, on its own lines; nothing when there is no text."""
    if not text:
        return ""
    text = text.replace("\\", "\\\\").replace('"""', '\\"\\"\\"')
    if text.endswith('"'):
        text = text[:-1] + '\\"'
    width = WIDTH - len(indent)
    lines = [line for paragraph in text.split("\n") for line in wrap(paragraph, width)]
    if len(lines) == 1 and len(lines[0]) + 6 <= width:
        return f'{indent}"""{lines[0]}"""\n'
    body = "\n".join(f"{indent}{line}".rstrip() for line in lines)
    return f'{indent}"""\n{body}\n{indent}"""\n'


def wrap(paragraph: str, width: int) -> list[str]:
    """A paragraph wrapped, a list item's lines hanging under its text (`- `, `1. `)."""
    lead = re.match(r"(\s*)(?:[-*] |\d+\. )?", paragraph)
    hang = " " * (lead.end() if lead else 0)
    return textwrap.wrap(paragraph, width, subsequent_indent=hang, break_long_words=False, break_on_hyphens=False) or [""]


def is_identifier(name: str) -> bool:
    return name.isidentifier() and not keyword.iskeyword(name)


def widens_enum(member: Schema, members: list[Schema]) -> bool:
    """A string member that only widens an enum: the API's open enums ("any other string")."""
    plain = member.get("type") == "string" and not any(k in member for k in ("enum", "$ref", "pattern", "format"))
    return plain and any(m is not member and m.get("type") == "string" and "enum" in m for m in members)


def split_union(text: str) -> list[str]:
    """The members of a union annotation, split only outside brackets."""
    parts, depth, start = [], 0, 0
    for i, char in enumerate(text):
        depth += {"[": 1, "]": -1}.get(char, 0)
        if depth == 0 and text.startswith(" | ", i):
            parts.append(text[start:i])
            start = i + 3
    return [*parts, text[start:]]


def union(parts: list[str]) -> str:
    seen: list[str] = []
    for part in parts:
        for piece in split_union(part):
            if piece not in seen:
                seen.append(piece)
    # None last, as Python writes optional types.
    return " | ".join([p for p in seen if p != "None"] + (["None"] if "None" in seen else []))


# --- Types ---------------------------------------------------------------------------------


@dataclass
class Types:
    schemas: dict[str, Schema]
    classes: dict[str, str] = field(default_factory=dict)
    aliases: dict[str, str] = field(default_factory=dict)
    taken: set[str] = field(default_factory=set)

    def __post_init__(self) -> None:
        self.taken = set(self.schemas)

    def generate(self) -> None:
        for name, schema in self.schemas.items():
            self.check(schema, name)
            if self.is_object(schema):
                self.define(name, schema, name)
            else:
                annotation = self.type_of(schema, name, name)
                self.aliases[name] = (
                    f"{name}: TypeAlias = {lit(annotation)}\n{docstring(schema.get('description'), '')}"
                )

    def check(self, schema: Schema, where: str) -> None:
        for key in schema:
            if key not in KEYWORDS:
                fail(where, f'unhandled keyword "{key}"')

    @staticmethod
    def parts(schema: Schema) -> list[Schema]:
        """allOf's members, less those that only document (`{ description }` beside a $ref)."""
        return [m for m in schema["allOf"] if not set(m) <= {"description", "example", "default"}]

    def is_object(self, schema: Schema) -> bool:
        if "allOf" in schema:
            parts = self.parts(schema)
            return not (len(parts) == 1 and "$ref" in parts[0])
        return "properties" in schema

    def flatten(self, schema: Schema, where: str) -> tuple[dict[str, Schema], list[str]]:
        """An object's properties and required keys, with allOf's members merged into one."""
        self.check(schema, where)
        if "$ref" in schema:
            name = ref_name(schema["$ref"], where)
            return self.flatten(self.schemas[name], name)
        properties: dict[str, Schema] = {}
        required: list[str] = []
        parts = self.parts(schema) if "allOf" in schema else [schema] if "properties" in schema else []
        if not parts:
            fail(where, "not an object with properties")
        for i, part in enumerate(parts):
            props, req = self.flatten(part, f"{where}.allOf[{i}]") if part is not schema else (
                part.get("properties", {}), part.get("required", [])
            )
            for key, prop in props.items():
                if key in properties and properties[key] != prop:
                    fail(where, f"allOf members disagree on {key}")
                properties[key] = prop
            required += [key for key in req if key not in required]
        return properties, required

    def child(self, parent: str, prop: str) -> str:
        """The name an inline object gets: its parent's name and the property's."""
        if parent.endswith("Error") and prop == "error":
            return parent + "Body"
        if parent.endswith("ErrorBody") and prop == "details":
            return parent[: -len("Body")] + "Details"
        return parent + camel(prop)

    def claim(self, name: str, where: str) -> str:
        if name in self.taken:
            fail(where, f"the generated name {name} is taken; name it in scripts/generate.py")
        self.taken.add(name)
        return name

    def define(self, name: str, schema: Schema, where: str) -> str:
        properties, required = self.flatten(schema, where)
        fields = []
        for key, prop in properties.items():
            annotation = self.type_of(prop, self.child(name, key), f"{where}.{key}")
            if key not in required:
                annotation = f"NotRequired[{annotation}]"
            fields.append((key, annotation, prop.get("description")))
        description = schema.get("description")
        if all(is_identifier(key) for key, _, _ in fields):
            body = "".join(f"    {key}: {annotation}\n{docstring(doc, '    ')}" for key, annotation, doc in fields)
            self.classes[name] = (
                f"class {name}(TypedDict):\n{docstring(description, '    ') or ''}"
                + ("\n" if description and fields else "")
                + (body or "    pass\n")
            )
        else:
            # A key Python can't write as a name (`from`): the functional syntax, its types as
            # strings since they are evaluated when the module loads.
            entries = "".join(
                (f"        # {textwrap.shorten(doc, WIDTH - 10)}\n" if doc else "") + f"        {lit(key)}: {lit(annotation)},\n"
                for key, annotation, doc in fields
            )
            self.classes[name] = f"{name} = TypedDict(\n    {lit(name)},\n    {{\n{entries}    }},\n)\n{docstring(description, '')}"
        return name

    def type_of(self, schema: Schema, context: str, where: str) -> str:
        """The annotation for a schema; an inline object becomes a class named `context`."""
        self.check(schema, where)
        if "$ref" in schema:
            return ref_name(schema["$ref"], where)
        if "allOf" in schema:
            if not self.is_object(schema):
                return ref_name(self.parts(schema)[0]["$ref"], where)
            return self.define(self.claim(context, where), schema, where)
        members = schema.get("anyOf") or schema.get("oneOf")
        if members:
            inline = [m for m in members if self.is_object(m) or m.get("type") == "object"]
            parts: list[str] = []
            is_open = False
            for i, member in enumerate(members):
                if widens_enum(member, members):
                    is_open = True
                    continue
                name = context if len(inline) <= 1 else f"{context}{i + 1}"
                parts.append(self.type_of(member, name, f"{where}.anyOf[{i}]"))
            # Listed values document what is known; `str` keeps any other allowed, so a value
            # added later within v1 still type-checks.
            if is_open:
                parts.append("str")
            return union(parts)
        types = schema["type"] if isinstance(schema.get("type"), list) else [schema["type"]] if "type" in schema else []
        if "enum" in schema:
            values = [v for v in schema["enum"] if v is not None]
            annotation = f"Literal[{', '.join(lit(v) for v in values)}]"
            return union([annotation, "None"]) if "null" in types or None in schema["enum"] else annotation
        if not types:
            return "Any"
        return union([self.primitive(t, schema, context, where) for t in types])

    def primitive(self, kind: str, schema: Schema, context: str, where: str) -> str:
        if kind == "string":
            return "str"
        if kind == "number":
            return "float"
        if kind == "integer":
            return "int"
        if kind == "boolean":
            return "bool"
        if kind == "null":
            return "None"
        if kind == "array":
            items = schema.get("items")
            return f"list[{self.type_of(items, singular(context), f'{where}.items')}]" if items else "list[Any]"
        if kind == "object":
            if "properties" in schema:
                return self.define(self.claim(context, where), schema, where)
            extra = schema.get("additionalProperties")
            if extra is False:
                return "dict[str, Never]"
            if extra is None or extra is True:
                return "dict[str, Any]"
            return f"dict[str, {self.type_of(extra, context + 'Value', f'{where}.additionalProperties')}]"
        return fail(where, f'unhandled type "{kind}"')

    def ref_or_plain(self, schema: Schema, where: str) -> str:
        """The annotation of a schema that needs no new class: a reference or a primitive."""
        self.check(schema, where)
        if "$ref" in schema:
            return ref_name(schema["$ref"], where)
        if "properties" in schema or "allOf" in schema or "anyOf" in schema or "oneOf" in schema:
            fail(where, "an inline object or union here; make it a named schema")
        if schema.get("type") == "array" and "items" in schema:
            return f"list[{self.ref_or_plain(schema['items'], f'{where}.items')}]"
        return self.type_of(schema, "Unnamed", where)


# --- Operations ----------------------------------------------------------------------------


def units_of(pattern: str) -> list[str] | None:
    """The units a quantity parameter's pattern accepts, `(pc|ly)` at its end, or None."""
    match = re.search(r"\(([A-Za-z_]+(?:\|[A-Za-z_]+)*)\)\\s\*\$$", pattern)
    return match.group(1).split("|") if match else None


def list_of(pattern: str) -> list[str] | None:
    """The values of a comma-separated list parameter, `^(?:a|b)(?:,(?:a|b))*$`, or None."""
    match = re.fullmatch(r"\^\(\?:([\w|]+)\)\(\?:,\(\?:\1\)\)\*\$", pattern)
    return match.group(1).split("|") if match else None


@dataclass
class Param:
    name: str
    annotation: str
    required: bool
    description: str | None
    units: list[str] | None = None


def query_param(parameter: Schema, where: str) -> Param:
    schema = parameter["schema"]
    if any(k in schema for k in ("$ref", "anyOf", "allOf", "oneOf")):
        fail(where, "a query parameter must be a plain schema")
    units = None
    if "enum" in schema:
        # A flag the API takes only as "true", leaving it out meaning every result.
        if schema["enum"] == ["true"]:
            annotation = "Literal[True]"
        else:
            annotation = f"Literal[{', '.join(lit(v) for v in schema['enum'])}]"
    elif schema.get("type") == "integer":
        annotation = "int"
    elif schema.get("type") == "number":
        annotation = "float"
    elif schema.get("type") != "string":
        annotation = fail(where, f"unhandled parameter type {schema.get('type')!r}")
    else:
        pattern = schema.get("pattern")
        values = list_of(pattern) if pattern else None
        units = units_of(pattern) if pattern else None
        if units:
            annotation = "QuantityLike"
        elif pattern in NUMBER_PATTERNS:
            annotation = "float"
        elif values:
            annotation = f"Sequence[Literal[{', '.join(lit(v) for v in values)}]]"
        else:
            annotation = "str"
    return Param(parameter["name"], annotation, bool(parameter.get("required")), parameter.get("description"), units)


def body_params(types: Types, schema: Schema, where: str) -> list[Param]:
    properties, required = types.flatten(schema, where)
    params = []
    for name, prop in properties.items():
        units = units_of(prop["pattern"]) if prop.get("type") == "string" and "pattern" in prop else None
        if units:
            annotation = "QuantityLike"
        elif prop.get("type") == "array":
            annotation = f"Sequence[{types.ref_or_plain(prop['items'], f'{where}.{name}.items')}]"
        else:
            annotation = types.ref_or_plain(prop, f"{where}.{name}")
        params.append(Param(name, annotation, name in required, prop.get("description"), units))
    return params


@dataclass
class Operation:
    id: str
    method: str
    path: str
    summary: str
    path_params: list[Param]
    query: list[Param]
    body: list[Param]
    response: str  # the response's annotation, or "bytes" for Arrow
    item: str | None  # a paged response's item annotation
    errors: list[str]  # the error envelopes it may answer with


def operations(doc: Schema, types: Types) -> list[Operation]:
    schemas = types.schemas
    result = []
    for path, methods in doc["paths"].items():
        for method, op in methods.items():
            where = f"{method.upper()} {path}"
            op_id = op.get("operationId") or fail(where, "no operationId")
            params = op.get("parameters", [])
            for p in params:
                if p["in"] not in ("path", "query"):
                    fail(where, f"a parameter in {p['in']}")
            path_params = [
                Param(p["name"], "str", True, p.get("description")) for p in params if p["in"] == "path"
            ]
            query = [query_param(p, f"{where} {p['name']}") for p in params if p["in"] == "query"]
            body_schema = op.get("requestBody", {}).get("content", {}).get(JSON_TYPE, {}).get("schema")
            if "requestBody" in op and not body_schema:
                fail(where, "a request body that is not JSON")
            body = body_params(types, body_schema, f"{where} body") if body_schema else []
            success = op["responses"].get("200") or op["responses"].get("201") or fail(where, "no 200 or 201")
            content = success.get("content", {})
            item = None
            if JSON_TYPE in content:
                schema = content[JSON_TYPE]["schema"]
                response = types.ref_or_plain(schema, f"{where} 200")
                resolved = schemas.get(response) or fail(where, "a response that isn't a named schema")
                props = resolved.get("properties", {})
                data, metadata = props.get("data", {}), props.get("metadata", {})
                metadata = schemas[ref_name(metadata["$ref"], where)] if "$ref" in metadata else metadata
                if data.get("type") == "array" and "page" in metadata.get("properties", {}):
                    item = types.ref_or_plain(data["items"], f"{where} 200 data")
            elif ARROW_TYPE in content:
                response = "bytes"
            else:
                response = fail(where, "a success response that is neither JSON nor Arrow")
            errors: list[str] = []
            for status, answer in op["responses"].items():
                if status.startswith("2"):
                    continue
                schema = answer.get("content", {}).get(JSON_TYPE, {}).get("schema") or fail(where, f"{status} not JSON")
                refs = [schema["$ref"]] if "$ref" in schema else [m.get("$ref", "") for m in schema.get("anyOf", schema.get("oneOf", []))]
                for ref in refs:
                    name = ref_name(ref, f"{where} {status}")
                    if name not in errors:
                        errors.append(name)
            result.append(Operation(op_id, method.upper(), path, op.get("summary", ""), path_params, query, body, response, item, errors))
    return result


# --- Errors --------------------------------------------------------------------------------


def error_class_name(code: str) -> str:
    return camel(code) if code.endswith("_error") else camel(code) + "Error"


def errors_module(doc: Schema, types: Types, ops: list[Operation]) -> str:
    schemas = types.schemas
    codes: dict[str, list[str]] = {}
    for op in ops:
        for name in op.errors:
            error = schemas[name].get("properties", {}).get("error", {})
            code = (error.get("properties", {}).get("code", {}).get("enum") or [None])[0]
            if not isinstance(code, str):
                fail(name, "isn't an error envelope")
            if name not in codes.setdefault(code, []):
                codes[code].append(name)
    out = [
        f'"""The errors the API answers with, one class per code. Generated from {doc["info"]["title"]} {doc["info"]["version"]}',
        "by scripts/generate.py: don't edit by hand.",
        "",
        "Catch one by its class (`except NotFoundError as e`), or every answer the API gave with",
        "ArcosmosError. A code added after this SDK was built arrives as an ArcosmosError with that code.",
        '"""',
        "",
        "from __future__ import annotations",
        "",
        "from . import types",
        "from ._exceptions import ArcosmosConnectionError, ArcosmosError",
        "",
    ]
    names = []
    for code, envelopes in codes.items():
        details: list[str] = []
        docs: list[str] = []
        for name in envelopes:
            error = schemas[name]["properties"]["error"]
            schema = error.get("properties", {}).get("details")
            if schema is not None:
                if "$ref" in schema:
                    details.append(f"types.{ref_name(schema['$ref'], name)}")
                elif "properties" in schema:
                    details.append(f"types.{name}Details")  # as Types.child names it
                else:
                    fail(f"{name}.error.details", "details that are neither a named schema nor an object")
            if schema is None or "details" not in error.get("required", []):
                details.append("None")
            docs.append(schemas[name].get("description", ""))
        cls = error_class_name(code)
        names.append(cls)
        description = " ".join(dict.fromkeys(d for d in docs if d)) or f"The API's `{code}` error."
        out += [
            "",
            f"class {cls}(ArcosmosError):",
            docstring(description, "    ").rstrip("\n"),
            "",
            f"    code: str = {lit(code)}",
            f"    details: {union(details)}",
            "",
        ]
    out += [
        "",
        "#: The class for each code the API documents.",
        "ERROR_CLASSES: dict[str, type[ArcosmosError]] = {",
        *[f"    {lit(code)}: {error_class_name(code)}," for code in codes],
        "}",
        "",
        "__all__ = [",
        *[f"    {lit(n)}," for n in ["ArcosmosConnectionError", "ArcosmosError", *names]],
        "]",
        "",
    ]
    return "\n".join(out)


# --- Modules -------------------------------------------------------------------------------


def types_module(doc: Schema, types: Types) -> str:
    head = f'''"""Every schema the API's responses and request bodies are made of, as TypedDicts.

Generated from {doc["info"]["title"]} {doc["info"]["version"]} (OpenAPI {doc["openapi"]}) by scripts/generate.py: don't
edit by hand. Responses are plain dicts as the API sends them; these say which keys they have.
An inline object is named for where it sits (`NearbyStar.object` is `NearbyStarObject`), and a
list of values the API may add to (an open enum) is written with `| str`.
"""

from __future__ import annotations

from typing import Any, Literal, Never, NotRequired, TypeAlias, TypedDict
'''
    classes = "\n\n".join(code.rstrip("\n") + "\n" for code in types.classes.values())
    aliases = "\n\n".join(code.rstrip("\n") + "\n" for code in types.aliases.values())
    return f"{head}\n\n{classes}\n\n{aliases}"


def operations_module(doc: Schema, ops: list[Operation]) -> str:
    out = [
        f'"""How the client sends each operation of {doc["info"]["title"]} {doc["info"]["version"]}: its method and path, the units',
        "each quantity parameter takes, and how it answers. Generated by scripts/generate.py.",
        '"""',
        "",
        "from __future__ import annotations",
        "",
        "from typing import Literal, TypedDict",
        "",
        "",
        "class OperationSpec(TypedDict):",
        "    method: str",
        "    path: str",
        '    #: Each query parameter, with the units it takes when it is a quantity.',
        "    query: dict[str, tuple[str, ...] | None]",
        "    #: Each field of the JSON body, likewise.",
        "    body: dict[str, tuple[str, ...] | None]",
        '    response: Literal["json", "arrow"]',
        "    paged: bool",
        "",
        "",
        "OPERATIONS: dict[str, OperationSpec] = {",
    ]

    def fields(params: list[Param]) -> str:
        return "{" + ", ".join(f"{lit(p.name)}: {tuple_of(p.units) if p.units else 'None'}" for p in params) + "}"

    for op in ops:
        out.append(
            f"    {lit(op.id)}: {{\"method\": {lit(op.method)}, \"path\": {lit(op.path)}, "
            f"\"query\": {fields(op.query)}, \"body\": {fields(op.body)}, "
            f"\"response\": {lit('arrow' if op.response == 'bytes' else 'json')}, \"paged\": {op.item is not None}}},"
        )
    out += ["}", ""]
    return "\n".join(out)


def tuple_of(items: list[str] | tuple[str, ...]) -> str:
    """A tuple as Python writes it: `("pc",)`, `("pc", "ly")`."""
    return "(" + ", ".join(lit(i) for i in items) + ("," if len(items) == 1 else "") + ")"


def method_doc(op: Operation, indent: str) -> str:
    lines = [op.summary.rstrip(".") + "." if op.summary else op.id, "", f"`{op.method} {op.path}`"]
    if op.item is not None:
        lines += ["", "Returns the first page. Iterate it for every result, page after page."]
    params = op.path_params + op.query + op.body
    if params:
        lines += ["", "Args:"]
        width = WIDTH - len(indent) - 8
        for p in params:
            text = p.description or ""
            if not text and not p.units:
                continue  # Its type says it all: a body field whose items are documented.
            if p.units:
                text = (text + " " if text else "") + f"Text with a unit, or an Astropy Quantity ({', '.join(p.units)})."
            wrapped = textwrap.wrap(f"{p.name}: {text}".rstrip(), width, break_long_words=False, break_on_hyphens=False)
            lines += [f"    {wrapped[0]}", *[f"        {w}" for w in wrapped[1:]]]
    text = "\n".join(lines).replace("\\", "\\\\").replace('"""', '\\"\\"\\"')
    body = "\n".join(f"{indent}{line}".rstrip() for line in text.split("\n"))
    return f'{indent}"""{body.lstrip()}\n{indent}"""\n'


def resources_module(doc: Schema, ops: list[Operation]) -> str:
    by_id = {op.id: op for op in ops}
    for op_id in METHODS:
        if op_id not in by_id:
            fail("METHODS", f"{op_id} isn't an operation of the document")
    for op in ops:
        if op.id not in METHODS and op.id not in WEBSITE_ONLY:
            fail(op.id, "a new operation: give it a method in METHODS, or list it in WEBSITE_ONLY")
    for namespace in {ns for ns, _ in METHODS.values()}:
        if namespace not in [n for n, _, _ in NAMESPACES]:
            fail("METHODS", f"{namespace} isn't in NAMESPACES")

    response_types = sorted({op.response for op in ops if op.id in METHODS and op.response != "bytes"} | {op.item for op in ops if op.item and op.id in METHODS})
    body_types = sorted({
        re.sub(r"^Sequence\[(.+)\]$", r"\1", p.annotation)
        for op in ops if op.id in METHODS for p in op.body
        if p.annotation not in ("QuantityLike", "str", "int", "float", "bool") and not p.annotation.startswith("Sequence[str")
    })
    imported = sorted(set(response_types) | set(body_types))
    out = [
        f'"""The API\'s routes as methods, sync and async, grouped as its paths are. Generated from',
        f'{doc["info"]["title"]} {doc["info"]["version"]} by scripts/generate.py: don\'t edit by hand.',
        '"""',
        "",
        "from __future__ import annotations",
        "",
        "from collections.abc import Mapping, Sequence",
        "from typing import TYPE_CHECKING, Any, Literal, Protocol, TypeAlias, cast",
        "",
        "from ._paging import AsyncPaged, Page",
        "from .types import (",
        *[f"    {name}," for name in imported],
        ")",
        "",
        "if TYPE_CHECKING:",
        "    from astropy.units import Quantity",
        "",
        "#: A quantity in a query: text with a unit, as the API takes it (\"10 ly\"), or an Astropy Quantity.",
        'QuantityLike: TypeAlias = "str | Quantity"',
        "",
        "",
        "class _SyncCaller(Protocol):",
        "    def _call(",
        "        self, operation: str, *, path: Mapping[str, str] | None = None,",
        "        query: Mapping[str, object] | None = None, body: Mapping[str, object] | None = None,",
        "    ) -> Any: ...",
        "",
        "    def _paged(",
        "        self, operation: str, *, path: Mapping[str, str] | None = None, query: Mapping[str, object] | None = None,",
        "    ) -> Page[Any, Any]: ...",
        "",
        "",
        "class _AsyncCaller(Protocol):",
        "    async def _call(",
        "        self, operation: str, *, path: Mapping[str, str] | None = None,",
        "        query: Mapping[str, object] | None = None, body: Mapping[str, object] | None = None,",
        "    ) -> Any: ...",
        "",
        "    def _paged(",
        "        self, operation: str, *, path: Mapping[str, str] | None = None, query: Mapping[str, object] | None = None,",
        "    ) -> AsyncPaged[Any, Any]: ...",
    ]

    for is_async in (False, True):
        for namespace, stem, description in NAMESPACES:
            cls = f"{'Async' if is_async else ''}{stem}Resource"
            out += [
                "",
                "",
                f"class {cls}:",
                docstring(description, "    ").rstrip("\n"),
                "",
                f"    def __init__(self, client: {'_AsyncCaller' if is_async else '_SyncCaller'}) -> None:",
                "        self._client = client",
            ]
            for op_id, (ns, method) in METHODS.items():
                if ns != namespace:
                    continue
                op = by_id[op_id]
                args = ["self", *[f"{p.name}: str" for p in op.path_params]]
                keywords = op.query + op.body
                if keywords:
                    args.append("*")
                    args += [
                        f"{p.name}: {p.annotation}" if p.required else f"{p.name}: {p.annotation} | None = None"
                        for p in sorted(keywords, key=lambda p: not p.required)
                    ]
                if op.item is not None:
                    returns = f"{'AsyncPaged' if is_async else 'Page'}[{op.response}, {op.item}]"
                else:
                    returns = op.response
                call = [f"{lit(op_id)}"]
                if op.path_params:
                    call.append("path={" + ", ".join(f"{lit(p.name)}: {p.name}" for p in op.path_params) + "}")
                if op.query:
                    call.append("query={" + ", ".join(f"{lit(p.name)}: {p.name}" for p in op.query) + "}")
                if op.body:
                    call.append("body={" + ", ".join(f"{lit(p.name)}: {p.name}" for p in op.body) + "}")
                is_coroutine = is_async and op.item is None
                signature = f"    {'async ' if is_coroutine else ''}def {method}({', '.join(args)}) -> {returns}:"
                if len(signature) > WIDTH:
                    signature = (
                        f"    {'async ' if is_coroutine else ''}def {method}(\n"
                        + "".join(f"        {a},\n" for a in args)
                        + f"    ) -> {returns}:"
                    )
                if op.item is not None:
                    head, tail = "self._client._paged(", ")"
                else:
                    head = f"cast({op.response}, {'await ' if is_coroutine else ''}self._client._call("
                    tail = "))"
                statement = f"        return {head}{', '.join(call)}{tail}"
                if len(statement) > WIDTH:
                    statement = (
                        f"        return {head}\n"
                        + "".join(f"            {c},\n" for c in call)
                        + f"        {tail}"
                    )
                out += ["", signature, method_doc(op, "        ").rstrip("\n"), statement]

    for is_async in (False, True):
        prefix = "Async" if is_async else ""
        caller = "_AsyncCaller" if is_async else "_SyncCaller"
        out += [
            "",
            "",
            f"class {prefix}Resources:",
            f'    """The API\'s routes, {"as coroutines" if is_async else "as methods"}: `objects.get(...)` is GET /objects/{{identifier}}."""',
            "",
            *[f"    {namespace}: {prefix}{stem}Resource" for namespace, stem, _ in NAMESPACES],
            "",
            f"    def _attach_resources(self, client: {caller}) -> None:",
            *[f"        self.{namespace} = {prefix}{stem}Resource(client)" for namespace, stem, _ in NAMESPACES],
        ]
    out.append("")
    return "\n".join(out)


def generate(doc: Schema) -> dict[str, str]:
    """The four modules for a document, by their path under src/arcosmos."""
    types = Types(doc["components"]["schemas"])
    types.generate()
    ops = operations(doc, types)
    return {
        "types.py": types_module(doc, types),
        "errors.py": errors_module(doc, types, ops),
        "_operations.py": operations_module(doc, ops),
        "_resources.py": resources_module(doc, ops),
    }


def main() -> None:
    doc = json.loads(DOCUMENT.read_text(encoding="utf-8"))
    files = generate(doc)
    for name, text in files.items():
        (PACKAGE / name).write_text(text, encoding="utf-8", newline="\n")
    print(f"src/arcosmos: {', '.join(files)} from {DOCUMENT.relative_to(ROOT.parent.parent).as_posix()}")


if __name__ == "__main__":
    main()
