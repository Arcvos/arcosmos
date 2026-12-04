# @arcosmos/erfa

[ERFA](https://github.com/liberfa/erfa) 2.0.1, the Essential Routines for Fundamental Astronomy,
translated line for line to TypeScript. ERFA is the BSD-licensed copy of the IAU's SOFA library,
and the C library behind Astropy's time and coordinate math (through pyerfa). Not published
yet: the plan for the `@arcosmos` packages is linked from the repo's AGENTS.md (Repo layout).

```ts
import { icrs2g, seps } from '@arcosmos/erfa'

const [l, b] = icrs2g(266.40498829 * (Math.PI / 180), -28.93617776 * (Math.PI / 180))
```

So far it has the functions `@arcosmos/astronomy` needs for angles, frames and time (72 of
ERFA's roughly 250):

- vectors and matrices, frame bias and IAU 2006 precession (`bp06`, `ecm06`, `pmat06`),
  Galactic (`icrs2g`), ecliptic (`eqec06`), epochs (`epj2jd`, `epb2jd`) and angle
  decomposition (`a2af`, `af2a`);
- calendars (`cal2jd`, `jd2cal`, `jdcalf`), dates and times with UTC's leap seconds (`dtf2d`,
  `d2dtf`), TAI−UTC (`dat`), and every time scale ERFA converts between: UTC, TAI, TT, TCG,
  TDB (with `dtdb`, Fairhead & Bretagnon's TDB−TT), TCB and UT1 (`utctai`, `taitt`, `tttdb`,
  `tdbtcb`, `utcut1` and their inverses);
- the Earth rotation angle (`era00`) and IAU 2006 Greenwich mean sidereal time (`gmst06`).

The rest follows as the library needs it.

## Conventions

- **One module per function**, named as pyerfa names it (`eraBp06` is `bp06`), so a bundler
  keeps only the functions used, and Astropy's source maps to it one to one.
- **Line for line:** ERFA's operation order, comments, variable names and coefficients are kept,
  so results match the C to the last bit wherever JavaScript's `Math` functions do.
- **Outputs are return values.** One output is returned as is; several are a tuple in ERFA's
  argument order, as pyerfa returns them. A function that changes its argument in place in C
  (`eraRz`) returns the result and leaves the argument as it was.
- **Status codes are returned,** as the tuple's last element (`af2a` gives `[rad, status]`),
  never thrown. Every function whose C returns an int status returns it, even one that is
  always 0 (`taitt`). An output C leaves unset when it returns an error is `NaN`.
- **C's types:** a character argument is a string (`dtf2d('UTC', ...)`, compared exactly, as
  `strcmp` does); `int` arrays (`ihmsf`, `iymdf`) are arrays of numbers; C's integer
  division, which truncates toward zero, is kept. A `long` is 64 bits here, so
  `jd2cal` is right where a Windows build of ERFA, with a 32-bit `long`, overflows (past JD
  5.4e8).
- Vectors are `Vec3` (three numbers) and matrices `Mat3` (three rows of three).

## Leap seconds

`dat` reads ERFA's built-in table (the last leap second is 2016 December 31) through
`eraDatini`, so it can be replaced at run time, as pyerfa and Astropy do with newer IERS
tables: `getLeapSeconds()` returns a copy of the table in use as `{ iyear, month, delat }`
rows, and `setLeapSeconds(table)` replaces it (copied; an empty table, or none, restores the
built-in one). As in ERFA, nothing is checked: keep the built-in rows and add to them, since
`dat` applies its pre-1972 drift to the table's first 14 rows and treats years before the
first row as before UTC. `dat` calls a year after 2028 (its release year, 2023, plus five)
dubious, status 1, whatever the table.

## Tests

- **ERFA's own tests** (`t_erfa_c.c`) are ported for every function, with ERFA's values and
  tolerances.
- **pyerfa replays:** `test/fixtures/pyerfa.json` holds pyerfa's outputs for 1,672 seeded
  random and edge-case inputs, written by `packages/astronomy/oracle/generate_erfa.py`, and 17
  more under a leap-second table with one more leap second. 5,209 of their 5,298 numbers match
  to the last bit; the rest differ only where V8's `sin`, `cos` and `atan2` round differently
  from the C maths library pyerfa was built with, by at most 1e-15. Of the calendar and
  time-scale functions' 1,688 numbers, all but one of `dtdb`'s (1 ulp) match to the last bit,
  and each case's status is ERFA's own, read from pyerfa's ufunc layer.

## License

ERFA's BSD-3-Clause license, in `LICENSE`. This is a library derived from SOFA, not SOFA itself.
