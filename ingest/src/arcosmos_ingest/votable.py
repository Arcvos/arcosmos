"""Column declarations from VOTable headers, and their lossless PostgreSQL types.

A TAP query returned as VOTable declares every column of the actual result, including
columns the service leaves out of TAP_SCHEMA. Loaders fetch a zero-row VOTable
alongside each CSV download and type columns from it.
"""

from __future__ import annotations

import xml.etree.ElementTree as ET
from dataclasses import dataclass
from pathlib import Path

# VOTable scalar datatypes with a lossless PostgreSQL equivalent. Anything else
# (arrays, complex numbers, bit fields) stops the load until it has a deliberate mapping.
PG_TYPES = {
    "char": "text",
    "unicodeChar": "text",
    "boolean": "boolean",
    "short": "smallint",
    "int": "integer",
    "long": "bigint",
    "float": "real",
    "double": "double precision",
}


@dataclass(frozen=True)
class Field:
    name: str
    datatype: str
    arraysize: str | None
    unit: str | None
    ucd: str | None
    description: str | None

    def pg_type(self) -> str | None:
        """PostgreSQL type that holds every value of this field exactly, if there is one."""
        if self.datatype in ("char", "unicodeChar"):
            return "text"
        if self.arraysize:
            return None
        return PG_TYPES.get(self.datatype)


def read_fields(path: Path) -> list[Field]:
    return parse_fields(path.read_bytes(), path.name)


def parse_fields(xml: bytes, where: str) -> list[Field]:
    """The FIELDs a VOTable declares, such as the one a VOParquet file carries in its
    metadata (IVOA.VOTable-Parquet.content)."""
    root = ET.fromstring(xml)
    status = root.find(".//{*}INFO[@name='QUERY_STATUS']")
    if status is not None and status.get("value") != "OK":
        message = (status.text or "").strip() or status.get("value")
        raise ValueError(f"{where}: query failed upstream: {message}")

    fields = []
    for element in root.findall(".//{*}FIELD"):
        description = element.find("{*}DESCRIPTION")
        fields.append(Field(
            name=element.get("name") or element.get("ID") or "",
            datatype=element.get("datatype", ""),
            arraysize=element.get("arraysize"),
            unit=element.get("unit") or None,
            ucd=element.get("ucd") or None,
            description=(description.text or "").strip() or None
            if description is not None else None,
        ))
    if not fields:
        raise ValueError(f"{where} declares no columns")
    return fields
