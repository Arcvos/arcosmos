import { describe, expect, it } from 'vitest'
import {
  ASTRONOMICAL_UNIT, COMPOUND_KINDS, DEFINITIONS, LIGHT_YEAR, LOG_KINDS, NOMINAL_EARTH_GM, NOMINAL_EARTH_RADIUS,
  NOMINAL_JUPITER_GM, NOMINAL_JUPITER_RADIUS, UnitConversionError, UnitParseError, unit,
} from '../src/index.ts'
import { REGISTRY, symbolUnit } from '../src/units.ts'

describe('the unit registry', () => {
  it('gives each symbol, alias and prefixed symbol the kind the type system reads', () => {
    for (const [symbol, def] of Object.entries(DEFINITIONS)) {
      expect(unit(symbol).kind, symbol).toBe(def.kind)
      for (const alias of 'aliases' in def ? def.aliases : []) expect(unit(alias).kind, alias).toBe(def.kind)
    }
    for (const [symbol, entry] of REGISTRY) {
      const def = Object.values(DEFINITIONS).find((d) => symbolUnit(symbol, entry).isEquivalent(unit(d === DEFINITIONS.m ? 'm' : symbol)))
      expect(def, symbol).toBeDefined()
    }
    expect(unit('km').kind).toBe('length')
    expect(unit('Myr').kind).toBe('time')
    expect(unit('mJy').kind).toBe('spectral flux density')
  })

  it('reads each compound and logarithmic unit the type system knows, and writes it back the same', () => {
    for (const [text, kind] of Object.entries({ ...COMPOUND_KINDS, ...LOG_KINDS })) {
      const u = unit(text)
      expect(u.kind, text).toBe(kind)
      expect(u.toString(), text).toBe(text)
    }
  })
})

describe('reading units', () => {
  it('reads products, quotients and powers written several ways', () => {
    const kmPerS = unit('km/s')
    for (const text of ['km / s', 'km s^-1', 'km s-1', 'km*s**-1', 'km s^(-1)']) {
      expect(unit(text).equals(kmPerS), text).toBe(true)
    }
    expect(unit('km s-1').toString()).toBe('km/s')
    expect(unit('erg/s/cm^2').toString()).toBe('erg/(s cm^2)')
    expect(unit('m^3/(kg s^2)').toString()).toBe('m^3/(kg s^2)')
    expect(unit('1/s').toString()).toBe('1/s')
    expect(unit('m^(1/2)').pow(2).equals(unit('m'))).toBe(true)
    expect(unit('µm').equals(unit('um'))).toBe(true)
    expect(unit('μas').equals(unit('uas'))).toBe(true)
  })

  it('reads the units the API publishes', () => {
    for (const text of ['deg', 'arcmin', 'mas', 'mas/yr', 'km/s', 'pc', 'kpc', 'AU', 'd', 'Gyr', 'K', 'mag', 'dex',
      'R_earth', 'M_earth', 'R_sun', 'M_sun', 'L_sun', 'S_earth', 'log10(L_sun)', 'log10(cm/s^2)']) {
      expect(unit(text).toString(), text).toBe(text)
    }
  })

  it('reads an empty unit as dimensionless', () => {
    expect(unit('').kind).toBe('dimensionless')
    expect(unit('').toString()).toBe('')
    expect(unit('R_sun/R_earth').kind).toBe('dimensionless')
  })

  it('refuses what it can\'t read, saying why', () => {
    expect(() => unit('W/m^2 Hz')).toThrow(/parentheses/)
    expect(() => unit('furlong')).toThrow(UnitParseError)
    expect(() => unit('2 m')).toThrow(UnitParseError)
    expect(() => unit('mag/s')).toThrow(/logarithmic/)
    expect(() => unit('s mag')).toThrow(/logarithmic/)
    expect(() => unit('log10(mag)')).toThrow(/logarithmic/)
    expect(() => unit('m^')).toThrow(UnitParseError)
    expect(() => unit('(m')).toThrow(UnitParseError)
    expect(() => unit('m)')).toThrow(UnitParseError)
    expect(() => unit('km', 'time')).toThrow(/length, not time/)
  })
})

describe('conversion factors', () => {
  it('cancels pi and G exactly, matching the factors written by hand', () => {
    expect(unit('arcsec').to(unit('deg'))).toBe(1 / 3600)
    expect(unit('arcmin').to(unit('deg'))).toBe(1 / 60)
    expect(unit('deg').to(unit('arcsec'))).toBe(3600)
    expect(unit('mas').to(unit('arcsec'))).toBe(0.001)
    expect(unit('M_jup').to(unit('M_earth'))).toBe(NOMINAL_JUPITER_GM / NOMINAL_EARTH_GM)
    expect(unit('R_jup').to(unit('R_earth'))).toBe(NOMINAL_JUPITER_RADIUS / NOMINAL_EARTH_RADIUS)
    expect(unit('h').to(unit('d'))).toBe(1 / 24)
    expect(unit('yr').to(unit('d'))).toBe(365.25)
    expect(unit('pc').to(unit('m'))).toBe(ASTRONOMICAL_UNIT * 648_000 / Math.PI)
    expect(unit('ly').to(unit('m'))).toBe(LIGHT_YEAR)
  })

  it('refuses units of different kinds, angles included', () => {
    expect(() => unit('pc').to(unit('s'))).toThrow(UnitConversionError)
    expect(() => unit('rad').to(unit(''))).toThrow(/angle.*dimensionless/)
    expect(() => unit('mag').to(unit('dex'))).toThrow(/Quantity.to/)
  })

  it('compares units by size and kind, however written', () => {
    expect(unit('km/s').equals(unit('m/ms'))).toBe(true)
    expect(unit('km/s').equals(unit('m/s'))).toBe(false)
    expect(unit('km/s').isEquivalent(unit('au/d'))).toBe(true)
    expect(unit('log10(L_sun)').isEquivalent(unit('log10(W)'))).toBe(true)
    expect(unit('log10(L_sun)').isEquivalent(unit('W'))).toBe(true)
    expect(unit('mag').isEquivalent(unit(''))).toBe(true)
    expect(unit('log10(L_sun)').isEquivalent(unit('m'))).toBe(false)
    expect(unit('mag').isEquivalent(unit('log10(L_sun)'))).toBe(false)
  })

  it('snaps fractional powers to small fractions, so float error doesn\'t build up', () => {
    expect(unit('m^0.1').pow(3).equals(unit('m^0.3'))).toBe(true)
    let sixth = unit('m^(1/6)')
    for (let i = 0; i < 5; i++) sixth = sixth.times(unit('m^(1/6)'))
    expect(sixth.kind).toBe('length')
    const none = unit('m^0.1 m^0.2/m^0.3')
    expect(none.kind).toBe('dimensionless')
    expect(none.toString()).toBe('')
    expect(unit('m^0.5').toString()).toBe('m^(1/2)')
    expect(unit(unit('m^0.3').toString()).equals(unit('m^0.3'))).toBe(true)
  })

  it('refuses a unit too large to hold, rather than carrying Infinity', () => {
    expect(() => unit('(pc/km)^20')).toThrow(RangeError)
  })

  it('reads a number in a unit only as the 1 of "1/s", or alone', () => {
    expect(unit('1/s').toString()).toBe('1/s')
    expect(unit('1').kind).toBe('dimensionless')
    expect(() => unit('1 pc')).toThrow(/1\/s/)
    expect(() => unit('2/s')).toThrow(UnitParseError)
  })

  it('names a kind it has no name for by its dimension', () => {
    expect(unit('m^3/(kg s^2)').kind).toBe('m^3 kg^-1 s^-2')
  })
})
