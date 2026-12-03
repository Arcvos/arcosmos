# @arcosmos/astronomy

Units and quantities with uncertainties for astronomy, in TypeScript. It needs no key and no
network, and runs the same in a browser, Node, Deno, Bun or a Worker. Not published yet: the
plan for the `@arcosmos` packages is linked from the repo's AGENTS.md (Repo layout).

So far it has units and quantities, angles as text, and directions on the sky in Astropy's
frames, built on `@arcosmos/erfa`, a TypeScript translation of ERFA. Time and star motion
come next.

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

## Angles and coordinates

```ts
import { formatAngle, parseAngle, q, skyCoord } from '@arcosmos/astronomy'

const m31 = skyCoord({ ra: '00h42m44.3s', dec: '+41d16m09s' })
m31.galactic.toString() // "121.174 -21.5729"
m31.transformTo('fk5', { equinox: 'J1975' })
m31.separation(skyCoord({ ra: q(10.6, 'deg'), dec: q(41.2, 'deg') })) // in degrees
m31.toString('hmsdms') // "00h42m44.3s +41d16m09s"

parseAngle('12:30:45.6', 'hourangle').to('deg') // 187.69 deg
formatAngle(q(187.69, 'deg'), { unit: 'hourangle', precision: 1 }) // "12h30m45.6s"
```

- **Frames:** ICRS, FK5 and the barycentric mean ecliptic at any equinox ("J1975", "B1950"),
  Galactic and Supergalactic, each defined as Astropy defines it. Astropy's Galactic goes
  through FK5 J2000; ERFA's own `icrs2g` uses the Hipparcos definition, up to about 25 mas away.
- **Agreement with Astropy:** within 0.0004 microarcseconds for every frame, which is
  floating-point rounding.
- **A coordinate is a direction** so far: no distance, proper motion, epoch or uncertainty.
- **Angle text** follows Astropy's `Angle`: the same grammar, refusals and range checks when
  reading, and `to_string`'s rounding, carrying and padding when writing, so a string
  written here is the one Astropy writes.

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

`pnpm test` checks everything against Astropy, from fixtures `oracle/` generates (see
`oracle/README.md`):

- `test/fixtures/astropy.json`: SI factors, kind names, conversion factors, refused
  conversions, logarithmic conversions and constants, and first-order propagation by the
  `uncertainties` package.
- `test/fixtures/astropy-coords.json`: every frame for 213 directions and back, 100
  separations and position angles, 102 angle strings (21 of them refused) and 92 formatted
  angles.
