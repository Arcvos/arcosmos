// Compile-time behavior: `tsc -p .` checks these, including each @ts-expect-error. The
// function holding the refused lines is never called, since they would throw when run.
import { describe, expectTypeOf, it } from 'vitest'
import { type Kind, type Quantity, type Unit, q, unit } from '../src/index.ts'

describe('types', () => {
  it('types a quantity by its unit where the type system knows it', () => {
    expectTypeOf(q(10, 'ly')).toEqualTypeOf<Quantity<'length'>>()
    expectTypeOf(q(10, 'Mpc')).toEqualTypeOf<Quantity<'length'>>()
    expectTypeOf(q(10, 'km/s')).toEqualTypeOf<Quantity<'speed'>>()
    expectTypeOf(q(10, 'mas/yr').kind).toEqualTypeOf<'angular speed'>()
    expectTypeOf(q(10, 'mag')).toEqualTypeOf<Quantity<'magnitude'>>()
    expectTypeOf(q(10, 'log10(L_sun)')).toEqualTypeOf<Quantity<'log(power)'>>()
    expectTypeOf(q(10, 'au/yr')).toEqualTypeOf<Quantity<Kind>>()
    expectTypeOf(unit('au/yr', 'speed')).toEqualTypeOf<Unit<'speed'>>()
    expectTypeOf(q(1, 'km').div(q(1, 's')).as('speed')).toEqualTypeOf<Quantity<'speed'>>()
  })

  it('keeps the kind through conversion and same-kind arithmetic', () => {
    expectTypeOf(q(1, 'mag').to('dex')).toEqualTypeOf<Quantity<'dex'>>()
    expectTypeOf(q(1, 'log10(L_sun)').to('log10(W)')).toEqualTypeOf<Quantity<'log(power)'>>()
    expectTypeOf(q(1, 'mag').plus(q(1, 'dex'))).toEqualTypeOf<Quantity<'magnitude'>>()
    expectTypeOf(q(10, 'ly').to('pc')).toEqualTypeOf<Quantity<'length'>>()
    expectTypeOf(q(10, 'ly').plus(q(1, 'pc'))).toEqualTypeOf<Quantity<'length'>>()
    expectTypeOf(q(10, 'ly').times(2)).toEqualTypeOf<Quantity<'length'>>()
    expectTypeOf(q(10, 'ly').times(q(1, 's'))).toEqualTypeOf<Quantity<Kind>>()
  })

  it('converts between log10 of a unit and the unit, and magnitudes and a plain number', () => {
    expectTypeOf(q(5.25, 'log10(L_sun)').to('L_sun')).toEqualTypeOf<Quantity<'power'>>()
    expectTypeOf(q(1, 'W').to('log10(L_sun)')).toEqualTypeOf<Quantity<'log(power)'>>()
    expectTypeOf(q(2.5, 'mag').to('')).toEqualTypeOf<Quantity<'dimensionless'>>()
    expectTypeOf(q(0.1, '').to('mag')).toEqualTypeOf<Quantity<'magnitude'>>()
  })

  it('accepts a quantity of any kind where any quantity will do', () => {
    const anyKind: Quantity = q(10, 'ly')
    const toAnything = () => anyKind.to('furlong')
    expectTypeOf(toAnything).returns.toEqualTypeOf<Quantity<Kind>>()
    expectTypeOf(anyKind.to('pc')).toEqualTypeOf<Quantity<'length'>>()
  })

  it('refuses mixing kinds at compile time', () => {
    const refused = () => {
      // @ts-expect-error a length plus a time
      q(1, 'pc').plus(q(1, 's'))
      // @ts-expect-error a length converted to a speed
      q(1, 'pc').to('km/s')
      // @ts-expect-error a length compared with a mass
      q(1, 'pc').compare(q(1, 'kg'))
      // @ts-expect-error a magnitude compared with a dex, which runs the other way
      q(1, 'mag').compare(q(1, 'dex'))
      // @ts-expect-error a speed unit where a length is needed
      q(1, 'pc').to(unit('km/s'))
      // @ts-expect-error log10 of a power to a length
      q(1, 'log10(L_sun)').to('m')
      // @ts-expect-error a magnitude's ratio is a plain number, not a power
      q(1, 'mag').to('W')
      // @ts-expect-error the sum of a log and a linear quantity isn't defined
      q(1, 'log10(L_sun)').plus(q(1, 'L_sun'))
    }
    expectTypeOf(refused).toBeFunction()
  })
})
