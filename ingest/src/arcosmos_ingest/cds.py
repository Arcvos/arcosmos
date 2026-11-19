"""Reading CDS (VizieR) catalogs: the ReadMe and its fixed-width data files.

A CDS ReadMe declares each data file's record length and row count (File Summary), and
each column's byte range, Fortran-style format, unit, label and explanation
(Byte-by-byte Description). An explanation can start with value limits ("[0/90]") and a
null marker: "?" means a blank field is null, and "?=-" means the text "-" is null too.
A numeric field whose marker is a dash is also null when it holds several dashes: JMDC
(II/345) declares "?=-" and writes "---".
"""

from __future__ import annotations

import csv
import gzip
import re
from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any


class ReadmeError(ValueError):
    pass


DASHES = re.compile(r"^-{20,}\s*$")
FILE_ROW = re.compile(r"^(?P<name>\S+)\s+(?P<lrecl>\d+)\s+(?P<records>\d+|\.)\s*(?P<expl>.*)$")
# Field lines start within the first few columns; continuation lines are indented deeply.
FIELD_LINE = re.compile(
    r"^ {0,8}(?P<start>\d+)(?:\s*-\s*(?P<end>\d+))?\s+"
    r"(?P<fmt>[AIFED]\d+(?:\.\d+)?)\s+(?P<unit>\S+)\s+(?P<label>\S+)\s*(?P<expl>.*)$"
)
EXPLANATION = re.compile(
    r"^(?:\[(?P<limits>[^\]]*)\])?\s*(?P<q>\?(?:=(?P<null>\S*))?)?\s*(?P<text>.*)$", re.S
)
# Formats wide enough to hold more significant digits than a float64 keeps (15).
EXACTNESS_CHECK_WIDTH = 18


@dataclass(frozen=True)
class CdsFile:
    name: str
    lrecl: int
    records: int | None
    explanation: str


@dataclass(frozen=True)
class CdsField:
    start: int              # 1-based, inclusive
    end: int
    fmt: str                # e.g. 'F20.16'
    unit: str | None        # None for dimensionless ('---')
    label: str
    explanation: str        # full text, including limits and null marker
    description: str
    nullable: bool
    null_value: str | None  # text meaning null in addition to blank, e.g. '-'
    limits: tuple[str, str] | None

    @property
    def kind(self) -> str:
        return self.fmt[0]

    @property
    def width(self) -> int:
        return int(re.match(r"[A-Z](\d+)", self.fmt).group(1))

    def pg_type(self) -> str:
        if self.kind == "A":
            return "text"
        if self.kind == "I":
            return "integer" if self.width <= 9 else "bigint" if self.width <= 19 else "numeric"
        return "double precision"

    def numeric_limits(self) -> tuple[float | None, float | None] | None:
        if not self.limits or self.kind == "A":
            return None
        try:
            lo, hi = (float(v) if v.strip() else None for v in self.limits)
        except ValueError:
            return None
        return lo, hi

    def details(self) -> dict[str, Any]:
        d: dict[str, Any] = {"bytes": f"{self.start}-{self.end}"}
        if self.nullable:
            d["null"] = self.null_value or "blank"
        if self.limits:
            d["limits"] = "/".join(self.limits)
        return d


@dataclass(frozen=True)
class Readme:
    files: dict[str, CdsFile]
    fields: dict[str, list[CdsField]]  # by data file name


def parse_readme(path: Path) -> Readme:
    # ReadMes are ASCII by convention; prose may still carry a stray byte.
    lines = path.read_text(encoding="ascii", errors="replace").splitlines()
    return Readme(files=_parse_file_summary(lines), fields=_parse_byte_by_byte(lines))


def _next_dashes(lines: list[str], start: int) -> int:
    for i in range(start, len(lines)):
        if DASHES.match(lines[i]):
            return i
    raise ReadmeError(f"Expected a dashed rule after line {start}")


def _parse_file_summary(lines: list[str]) -> dict[str, CdsFile]:
    try:
        start = next(i for i, line in enumerate(lines) if line.startswith("File Summary:"))
    except StopIteration:
        raise ReadmeError("No File Summary section") from None
    top = _next_dashes(lines, start + 1)
    if "FileName" not in lines[top + 1] or not DASHES.match(lines[top + 2]):
        raise ReadmeError("Unexpected File Summary header")

    rows: list[list[str]] = []
    for line in lines[top + 3:]:
        if DASHES.match(line):
            break
        m = FILE_ROW.match(line)
        if m and not line[0].isspace():
            rows.append([m["name"], m["lrecl"], m["records"], m["expl"]])
        elif line.strip() and rows:
            rows[-1][3] += " " + line.strip()
    return {
        name: CdsFile(name, int(lrecl), None if records == "." else int(records), expl.strip())
        for name, lrecl, records, expl in rows
    }


def _parse_byte_by_byte(lines: list[str]) -> dict[str, list[CdsField]]:
    result: dict[str, list[CdsField]] = {}
    for i, line in enumerate(lines):
        m = re.match(r"^Byte-by-byte Description of file:\s*(.*)$", line)
        if not m:
            continue
        names = m.group(1).split()
        top = _next_dashes(lines, i + 1)
        for extra in lines[i + 1:top]:  # file names can wrap onto more lines
            names += extra.split()
        if "Bytes" not in lines[top + 1] or not DASHES.match(lines[top + 2]):
            raise ReadmeError(f"Unexpected Byte-by-byte header for {names}")

        raw: list[dict[str, Any]] = []
        for body in lines[top + 3:]:
            if DASHES.match(body):
                break
            fm = FIELD_LINE.match(body)
            if fm:
                raw.append(fm.groupdict())
            elif body.strip():
                if not raw:
                    raise ReadmeError(f"Continuation line before any field: {body!r}")
                raw[-1]["expl"] += " " + body.strip()
        fields = [_field(r) for r in raw]
        if len({f.label for f in fields}) != len(fields):
            raise ReadmeError(f"Duplicate labels in {names}")
        for name in names:
            result[name] = fields
    return result


def _field(raw: dict[str, Any]) -> CdsField:
    explanation = raw["expl"].strip()
    em = EXPLANATION.match(explanation)
    limits = None
    if em["limits"] is not None and "/" in em["limits"]:
        lo, hi = em["limits"].split("/", 1)
        limits = (lo.strip(), hi.strip())
    start = int(raw["start"])
    return CdsField(
        start=start,
        end=int(raw["end"]) if raw["end"] else start,
        fmt=raw["fmt"],
        unit=None if raw["unit"] == "---" else raw["unit"],
        label=raw["label"],
        explanation=explanation,
        description=em["text"].strip(),
        nullable=em["q"] is not None,
        null_value=em["null"] or None,
        limits=limits,
    )


@dataclass
class Conversion:
    rows: int = 0
    max_line_length: int = 0
    # Columns with a value that a float64 can't hold exactly; these load as numeric.
    inexact: set[str] = field(default_factory=set)


def to_csv(data_path: Path, fields: list[CdsField], out_path: Path) -> Conversion:
    """Convert a fixed-width CDS data file to CSV with a header of the field labels.

    Values are passed through as text, stripped of padding. Blank fields and declared
    null markers become empty unquoted fields, which COPY loads as NULL.
    """
    slices = [(f.start - 1, f.end) for f in fields]
    nulls = [f.null_value if f.nullable else None for f in fields]
    # A run of dashes can't be a number, so where the marker is a dash it means null too.
    # Text fields keep the value: there a run of dashes may be what the catalog wrote.
    dashes = [null is not None and null.strip("-") == "" and f.kind != "A"
              for f, null in zip(fields, nulls)]
    d_format = [f.kind == "D" for f in fields]
    checked = [i for i, f in enumerate(fields)
               if f.kind in "FED" and f.width >= EXACTNESS_CHECK_WIDTH]
    result = Conversion()

    opener = gzip.open if data_path.suffix == ".gz" else open
    with (
        opener(data_path, "rt", encoding="ascii", newline="") as src,
        open(out_path, "w", encoding="ascii", newline="") as dst,
    ):
        writer = csv.writer(dst, lineterminator="\n")
        writer.writerow([f.label for f in fields])
        for line in src:
            line = line.rstrip("\r\n")
            if not line.strip():
                continue
            result.rows += 1
            result.max_line_length = max(result.max_line_length, len(line))
            values: list[str | None] = []
            for (a, b), null, dash, is_d in zip(slices, nulls, dashes, d_format):
                value = line[a:b].strip()
                if not value or (null is not None and value == null) \
                        or (dash and value.strip("-") == ""):
                    values.append(None)
                else:
                    values.append(value.replace("D", "E").replace("d", "e") if is_d else value)
            for i in checked:
                value = values[i]
                label = fields[i].label
                if value is not None and label not in result.inexact and not _float64_exact(value):
                    result.inexact.add(label)
            writer.writerow(values)
    return result


def _float64_exact(text: str) -> bool:
    """True if the float64 nearest `text`, printed with as many decimals, gives `text` back.

    Such text is just a long rendering of a float64 (common in files written from
    double-precision data), so storing the float64 loses nothing.
    """
    mantissa = re.split(r"[eE]", text, maxsplit=1)[0]
    decimals = len(mantissa.split(".", 1)[1]) if "." in mantissa else 0
    style = "e" if mantissa != text else "f"
    try:
        return Decimal(format(float(text), f".{decimals}{style}")) == Decimal(text)
    except (ValueError, InvalidOperation):
        return False
