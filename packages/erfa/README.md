# @arcosmos/erfa

[ERFA](https://github.com/liberfa/erfa) 2.0.1, the Essential Routines for Fundamental Astronomy,
translated line for line to TypeScript. ERFA is the BSD-licensed copy of the IAU's SOFA library,
and the C library behind Astropy's time and coordinate math (through pyerfa). Not published
yet: the plan for the `@arcosmos` packages is linked from the repo's AGENTS.md (Repo layout).

```ts
import { icrs2g, seps } from '@arcosmos/erfa'

const [l, b] = icrs2g(266.40498829 * (Math.PI / 180), -28.93617776 * (Math.PI / 180))
```

So far it has the functions `@arcosmos/astronomy` needs for angles and frames (47 of ERFA's
roughly 250): vectors and matrices, frame bias and IAU 2006 precession (`bp06`, `ecm06`,
`pmat06`), Galactic (`icrs2g`), ecliptic (`eqec06`), epochs (`epj2jd`, `epb2jd`) and angle
decomposition (`a2af`, `af2a`). The rest follows as the library needs it.

## Conventions

- **One module per function**, named as pyerfa names it (`eraBp06` is `bp06`), so a bundler
  keeps only the functions used, and Astropy's source maps to it one to one.
- **Line for line:** ERFA's operation order, comments, variable names and coefficients are kept,
  so results match the C to the last bit wherever JavaScript's `Math` functions do.
- **Outputs are return values.** One output is returned as is; several are a tuple in ERFA's
  argument order, as pyerfa returns them. A function that changes its argument in place in C
  (`eraRz`) returns the result and leaves the argument as it was.
- **Status codes are returned,** as the tuple's last element (`af2a` gives `[rad, status]`),
  never thrown.
- Vectors are `Vec3` (three numbers) and matrices `Mat3` (three rows of three).

## Tests

- **ERFA's own tests** (`t_erfa_c.c`) are ported for every function, with ERFA's values and
  tolerances.
- **pyerfa replays:** `test/fixtures/pyerfa.json` holds pyerfa's outputs for 924 seeded random
  and edge-case inputs, written by `packages/astronomy/oracle/generate_erfa.py`. 3,522 of its
  3,610 numbers match to the last bit; the rest differ only where V8's `sin`, `cos` and `atan2`
  round differently from the C maths library pyerfa was built with, by at most 1e-15.

## License

ERFA's BSD-3-Clause license, in `LICENSE`. This is a library derived from SOFA, not SOFA itself.
