# @arcosmos/astronomy

Units and quantities with uncertainties for astronomy, in TypeScript. It needs no key and no
network, and runs the same in a browser, Node, Deno, Bun or a Worker. Not published yet: the
plan for the `@arcosmos` packages is linked from the repo's AGENTS.md (Repo layout).

So far it has units and quantities. Angles and frames, time and star motion come next, built on
`@arcosmos/erfa`, a TypeScript translation of ERFA.

```ts
import { q, unit, fromMeasurement } from '@arcosmos/astronomy'

const d = q(4.2465, 'ly', { sigma: 0.0003 }).to('pc') // about 1.3020 ± 0.0001 pc
unit('mas/yr').kind // "angular speed"

q(1, 'pc').plus(q(1, 's')) // compile error: a length plus a time
q(1, 'pc').to('km/s') // compile error: a length to a speed

// A measurement from the Arcosmos API, uncertainty and limit included.
const mass = fromMeasurement({ value: 1.07, unit: 'M_jup', uncertainty: { kind: 'asymmetric', plus: 0.1, minus: -0.05 } })
mass.to('M_earth') // errors scaled exactly
```

## Units

- Symbols, aliases and SI prefixes as Astropy writes them (`ly` and `lyr`, `R_sun` and `solRad`,
  `km`, `Myr`, `mas`), plus `S_earth`, the flux Earth receives from the Sun.
- Products, quotients and powers: `km/s`, `erg/(cm^2 s)`, `m s-1`, `m^(1/2)`. After a `/`, a
  product needs parentheses: `W/m^2 Hz` is refused rather than guessed.
- Logarithmic units: `mag`, `dex`, and `log10(X)` (Astropy's `dex(X)`). Magnitudes and dex
  convert to each other, and log10 of a unit to log10 of another of its kind.
- Angles are a dimension of their own, as in Astropy: `rad` doesn't convert to a plain number.
- Units are defined from exact constants: IAU 2012 B2 (au), IAU 2015 B2 (pc) and B3 (nominal
  solar and planetary values), and CODATA (G). Pi and G cancel exactly where they can, so
  arcsec to deg is exactly 1/3600 and M_jup to M_earth is a ratio of GMs.

## Uncertainties

A quantity's uncertainty takes the forms the Arcosmos API publishes: a symmetric sigma,
asymmetric errors (plus >= 0, minus <= 0), or 16th and 84th percentiles. It may also be an
upper or lower limit.

- **None given means none known.** Anything computed from it has none either. An exact value
  has `sigma: 0`.
- **Converting units and scaling by a number are exact**, for every form of uncertainty and
  for limits. A factor that reverses order (mag to dex, negation) swaps plus and minus, and
  upper and lower.
- **Arithmetic between quantities propagates symmetric errors to first order**, treating the
  operands as independent, so `a.minus(a)` has sigma × √2.
- **Asymmetric errors, percentiles and limits are refused in arithmetic.** First-order
  propagation doesn't define them, so `symmetrized("larger")` or `symmetrized("mean")` says how
  to turn them into one sigma first.

## Types

A quantity is typed by its kind where the type system knows its unit: `q(10, 'ly')` is a
`Quantity<'length'>`. It knows every symbol, every prefixed symbol and common compound units
(`COMPOUND_KINDS`). Any other unit works too, typed as any kind; `unit('au/yr', 'speed')` or
`.as('speed')` names its kind, checked when it runs.

## Tests

`pnpm test` checks the units and quantities against Astropy: `test/fixtures/astropy.json` holds
its SI factors, kind names, conversion factors, refused conversions, logarithmic conversions
and constants, and first-order propagation by the `uncertainties` package. `oracle/` generates
it; see `oracle/README.md`.
