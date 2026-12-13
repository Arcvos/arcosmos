# @arcosmos/astronomy

Units and quantities with uncertainties for astronomy, in TypeScript. It needs no key and no
network, and runs the same in a browser, Node, Deno, Bun or a Worker. Version 0.x: the surface
may still change.

```sh
npm install @arcosmos/astronomy
```

So far it has units and quantities, angles as text, positions on the sky in Astropy's frames
with their distance and space motion, distances from parallaxes, a star's habitable zone, and times
in Astropy's time scales, built on `@arcosmos/erfa`, a TypeScript translation of ERFA.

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
- **Many positions at once:** `frameRotation('icrs', 'galactic')` is the matrix a SkyCoord is
  turned by, for cartesian vectors on plain numbers, where a SkyCoord per star would cost too
  much (a map of 300,000 stars). Its transpose turns back.
- **A coordinate may carry** a distance (or a parallax), proper motions, a radial velocity and
  an `obstime`, as below. Not yet an uncertainty: a quantity with one is refused.
- **Angle text** follows Astropy's `Angle`: the same grammar, refusals and range checks when
  reading, and `to_string`'s rounding, carrying and padding when writing, so a string
  written here is the one Astropy writes. Separators longer than a character go in a list,
  as Astropy's tuple: `{ sep: ['h ', 'm ', 's'] }` writes "14h 29m 34.16s".

## Space motion

```ts
import { moveStar, q, skyCoord, time } from '@arcosmos/astronomy'

const barnard = skyCoord({
  ra: q(269.452077, 'deg'), dec: q(4.693365, 'deg'),
  pmRaCosdec: q(-801.551, 'mas/yr'), pmDec: q(10362.394, 'mas/yr'),
  parallax: q(546.9759, 'mas'), radialVelocity: q(-110.11, 'km/s'),
  obstime: time('J2000'),
})
barnard.applySpaceMotion({ newObstime: time('J2016') }) // at Gaia DR3's epoch
barnard.applySpaceMotion({ dt: q(100, 'yr') }).pmDec // 10,491 mas/yr: it grows as the star nears
barnard.galactic.pmB // proper motions turn with the frame

// Many stars between the same two times, on plain numbers.
moveStar({ raDeg: 269.452077, decDeg: 4.693365, pmRaCosdecMasYr: -801.551, pmDecMasYr: 10362.394,
  parallaxMas: 546.9759, radialVelocityKmS: -110.11 }, time('J2000'), time('J2016'))
```

- **As Astropy's `apply_space_motion`:** to ICRS, through ERFA's `pmsafe` with both times in
  TDB, and back to the coordinate's frame. The star moves in a straight line in space, with the
  light-time and perspective effects ERFA includes, so a star coming nearer speeds up on the sky.
- **Give the new time or the interval.** `newObstime` needs the coordinate's `obstime`. With
  `dt` and no `obstime`, the interval is counted from J2000 (TT) and the result has no `obstime`,
  as in Astropy.
- **What's missing is assumed as Astropy assumes it:** no parallax puts the star far away, no
  radial velocity is zero. A coordinate with a distance and a radial velocity but no proper
  motion moves along the line of sight.
- **pmsafe's safeguards apply.** A parallax too small for the proper motion is raised until the
  speed across the sky is about 1% of light's (the result's distance is the raised one), and a
  star faster than half the speed of light doesn't move.
- **One deliberate difference:** a radial velocity that wasn't given stays unknown. Astropy
  reports pmsafe's, which comes from the distance pmsafe assumed (up to 1.3 km/s in the tests).
- **`moveStar`** does the same on plain numbers (degrees, mas/yr, mas, km/s), for moving many
  stars without making a coordinate for each. A parallax of zero or less counts as unknown. The
  Arcosmos API's cross-match moves SIMBAD's stars with it.
- **Agreement with Astropy:** positions within 1e-6 mas and proper motions within 1e-11 mas/yr
  over 87 motions, frames and epochs from 1900 to 2100, and the same refusals. Where pmsafe
  raises a parallax, distance and radial velocity agree within 1e-10 of themselves: the raised
  value comes from the separation of two nearly equal directions, where V8's and MSVC's sine
  and cosine differ in the last bit.

## Time

```ts
import { q, time } from '@arcosmos/astronomy'

const t = time('2016-12-31T23:59:59', { scale: 'utc' })
t.plus(q(1, 's')).isot // "2016-12-31T23:59:60.000", the leap second
t.tt.isot // "2017-01-01T00:01:07.184"
time('2017-01-01T00:00:00').minus(t) // 1.9999999999939178 s, counted in TAI, as Astropy gives it
time('J2000').jd // 2451545, in TT
time(2451545, { format: 'jd', scale: 'tdb' }).tcb.mjd
```

- **Held as Astropy holds a time:** two numbers whose sum is the Julian date, a whole day and a
  fraction, renormalized after every step, so precision stays well under a nanosecond.
- **Scales:** UTC, TAI, TT, TDB, TCG and TCB, converted through ERFA along Astropy's paths. TDB
  is computed at the geocenter, as Astropy does without a location. UT1, which needs Earth
  orientation data, comes later.
- **Leap seconds** are ERFA's table, the last at the end of 2016. ERFA calls UTC after 2028
  dubious, since a leap second could be announced; this carries on, as Astropy does.
- **Formats:** `jd`, `mjd`, `jyear`, `byear`, `unix`, `iso`, `isot`, and `jyear_str` and
  `byear_str` ("J2000.5"), read and written as Astropy does, ISO text through ERFA's `d2dtf`.
- **Arithmetic** takes durations as quantities. On a UTC time it counts in TAI, so a leap second
  counts as the second it is.
- **Agreement with Astropy:** of 726 conversions, 709 give Astropy's two numbers to the last bit
  and the rest are within 10 picoseconds. All 3,200 formatted strings are identical, and so is
  what is read and refused.

## Units

- Symbols, aliases and SI prefixes as Astropy writes them (`ly` and `lyr`, `R_sun` and `solRad`,
  `km`, `Myr`, `mas`), plus `S_earth`, the flux Earth receives from the Sun.
- Products, quotients and powers: `km/s`, `erg/(cm^2 s)`, `m s-1`, `m^(1/2)`. After a `/`, a
  product needs parentheses: `W/m^2 Hz` is refused rather than guessed.
- Logarithmic units: `mag`, `dex`, and `log10(X)` (Astropy's `dex(X)`). Magnitudes and dex
  convert to each other, log10 of a unit to log10 of another of its kind, and log10 of a unit
  to the unit and back (`q(5.25, "log10(L_sun)").to("L_sun")`), as do mag and dex and a plain
  number. A value of zero or less has no logarithm, and is refused.
- Angles are a dimension of their own, as in Astropy: `rad` doesn't convert to a plain number.
- Units are defined from exact constants: IAU 2012 B2 (au), IAU 2015 B2 (pc) and B3 (nominal
  solar and planetary values), and CODATA (G). Pi and G cancel exactly where they can, so
  arcsec to deg is exactly 1/3600 and M_jup to M_earth is a ratio of GMs.

## Uncertainties

A quantity's uncertainty takes the forms the Arcosmos API publishes: a symmetric sigma,
asymmetric errors (plus >= 0, minus <= 0), 16th and 84th percentiles, or the error ellipse
SIMBAD gives a proper motion. It may also be an upper or lower limit.

- **None given means none known.** Anything computed from it has none either. An exact value
  has `sigma: 0`.
- **Converting units and scaling by a number are exact**, for limits and for every form of
  uncertainty, except that scaling refuses an error ellipse (below). A factor that reverses
  order (mag to dex, negation) swaps plus and minus, and upper and lower.
- **Between log10 of a unit and the unit, each end of an error converts**, since the map
  isn't linear: 5.25 ± 0.1 in log10(L_sun) is 177,828 L_sun +46,044 / -36,574, the interval
  the error stands for, exactly. A symmetric error becomes an asymmetric one, wider on the
  upper side than first order (L ln 10 sigma) would make it. Percentiles and limits convert
  as points, and an end with no logarithm (2 ± 3 L_sun into log10) is refused.
- **Arithmetic between quantities propagates symmetric errors to first order**, treating the
  operands as independent, so `a.minus(a)` has sigma × √2.
- **Asymmetric errors, percentiles and limits are refused in arithmetic.** First-order
  propagation doesn't define them, so `symmetrized("larger")` or `symmetrized("mean")` says how
  to turn them into one sigma first.
- **An error ellipse only follows a change of unit.** It is the error of a vector, a proper
  motion's two components together, and both components carry it. What it means for one
  component after scaling, arithmetic or symmetrizing depends on the other, so those refuse it.
  Its axes are in the value's unit (`fromMeasurement` converts them from the unit the API
  names), and `toJSON()` writes it back with that unit, as the API does.

## Distances

```ts
import { distanceFromParallax, distanceModulus, distanceModulusPc, parallaxDistancePc, q } from '@arcosmos/astronomy'

const d = distanceFromParallax(q(768.0665, 'mas', { sigma: 0.0499 })) // 1.30197 ± 0.00008 pc
const absoluteG = q(8.984749, 'mag').minus(distanceModulus(d)) // G less the distance modulus

parallaxDistancePc(768.0665) // the same on plain numbers, for many stars
distanceModulusPc(1.30197)
```

- **As Astropy's `Distance`:** `Distance(parallax=...)` and `Distance.distmod`, 5 log10(d / 10 pc).
- **Errors to first order**, as any computation here: d × sigma / parallax, and 5 / ln 10 ×
  sigma / d. Limits, asymmetric errors and percentiles are refused, as in arithmetic.
- **A parallax or distance of zero or less** gives no distance or modulus: the quantity forms
  throw, and the plain-number forms give NaN. Neither corrects for anything: 1 / parallax is
  biased once the error passes about a tenth of the parallax, and Gaia's parallaxes carry a
  zero-point offset.

## The habitable zone

```ts
import { habitableZone, habitableZoneFlux, habitableZonePlace } from '@arcosmos/astronomy'

const sun = habitableZone(5772, 1) // temperature in K, luminosity in L_sun
sun.distance // { recentVenus: 0.751, runawayGreenhouse: 0.951, maximumGreenhouse: 1.677, earlyMars: 1.769 } au
sun.flux // the same edges as starlight, in S_earth

habitableZone(2566, 5.53e-4) // TRAPPIST-1: clamped to 2600 K, and `clamped: true` says so
habitableZonePlace(1 / 0.723 ** 2, 5772) // Venus: 'interior', more light than the zone allows
habitableZoneFlux(3300, { planetMass: 5 }) // the inner edge for a planet of 5 Earth masses
```

- **Kopparapu et al. 2014** (ApJL 787, L29), the model most habitable-zone work quotes: each
  edge is a starlight fitted as a polynomial in the star's effective temperature (its Table 1,
  `KOPPARAPU_2014`), and lies at sqrt(L / S_eff) au. A cooler star's zone sits at less starlight,
  since its redder light is reflected less.
- **Four edges, inner to outer:** recent Venus and early Mars bound the optimistic zone, the
  runaway and maximum greenhouse the conservative one. Only the runaway greenhouse depends on the
  planet's mass, fitted for 0.1, 1 (the default) and 5 Earth masses.
- **The fits hold for 2600 to 7200 K.** A star outside that range gets the edges of the nearest
  end, and `clamped` says so, so a page can say so too. Plain numbers only, with no errors.
- **A model's answer, not a measurement:** a planet in the zone may have no water or atmosphere.

## Printing a computed value

Published values are printed as published. A value computed from them is rounded to what
its uncertainty allows, as results are quoted: `roundToUncertainty(46.3523, 0.8641)` gives
`{ value: '46.35', error: '0.86' }`, the error to two significant digits and the value to the
same place. A value whose inputs had no errors gets `roundToSignificant(value, 3)`, to be
marked as approximate.

## Types

A quantity is typed by its kind where the type system knows its unit: `q(10, 'ly')` is a
`Quantity<'length'>`. It knows every symbol, every prefixed symbol and common compound units
(`COMPOUND_KINDS`). Any other unit works too, typed as any kind; `unit('au/yr', 'speed')` or
`.as('speed')` names its kind, checked when it runs.

## Tests

`pnpm test` checks everything against Astropy, from fixtures `oracle/` generates (see
`oracle/README.md`):

- `test/fixtures/astropy.json`: SI factors, kind names, conversion factors, refused
  conversions, logarithmic conversions (between log10 of a unit and the unit too, each end of
  an error converted), constants, distances from parallaxes and distance moduli, and
  first-order propagation by the `uncertainties` package.
- `test/fixtures/astropy-coords.json`: every frame for 213 directions and back, 100
  separations and position angles, 102 angle strings (21 of them refused) and 97 formatted
  angles.
- `test/fixtures/astropy-time.json`: conversions between every scale and format, text read and
  refused, and arithmetic across leap seconds.
- `test/habitable-zone.test.ts` holds the zone to Kopparapu et al. 2014: its Table 1, its
  abstract's inner edges for 0.1 and 5 Earth masses, and the Sun's zone.
- `test/fixtures/astropy-motion.json`: 93 calls to `apply_space_motion` (6 refused), on real
  stars from SIMBAD and random ones, in every frame, with the inputs Astropy passed to `pmsafe`;
  and proper motions, distances and radial velocities through every frame for 56 stars.

## License

Apache License 2.0, in `LICENSE`. The rest of the Arcosmos repository is under other licenses:
its `LICENSING.md` lists them.
