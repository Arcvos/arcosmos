"""Reading CDS fixed-width files: null markers, as ReadMes declare them and as files write them."""

import csv

from arcosmos_ingest import cds

README = """\
File Summary:
--------------------------------------------------------------------------------
 FileName      Lrecl  Records   Explanations
--------------------------------------------------------------------------------
t.dat             20        3   Test table
--------------------------------------------------------------------------------

Byte-by-byte Description of file: t.dat
--------------------------------------------------------------------------------
   Bytes Format Units   Label     Explanations
--------------------------------------------------------------------------------
   1-  6  A6    ---     Name      Name
   8- 14  F7.4  mas     Diam      ?=- Diameter
  16- 20  A5    ---     Band      ?=- Band
--------------------------------------------------------------------------------
"""


def _convert(tmp_path, rows):
    (tmp_path / "ReadMe").write_text(README)
    lines = [f"{name:<6} {diam:>7} {band:<5}" for name, diam, band in rows]
    (tmp_path / "t.dat").write_text("\n".join(lines) + "\n")
    fields = cds.parse_readme(tmp_path / "ReadMe").fields["t.dat"]
    out = tmp_path / "t.csv"
    cds.to_csv(tmp_path / "t.dat", fields, out)
    return list(csv.reader(open(out)))[1:]


def test_a_run_of_dashes_is_null_in_a_numeric_field_whose_marker_is_a_dash(tmp_path):
    # JMDC (II/345) declares "?=-" and writes "---".
    rows = _convert(tmp_path, [("a", "41.0100", "K"), ("b", "---", "-"), ("c", "-", "---")])
    # Text keeps a run of dashes: there it may be what the catalog wrote.
    assert rows == [["a", "41.0100", "K"], ["b", "", ""], ["c", "", "---"]]
