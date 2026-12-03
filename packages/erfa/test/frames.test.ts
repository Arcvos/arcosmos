// ERFA's own tests (t_erfa_c.c, ERFA 2.0.1) for Galactic and ecliptic coordinates.
import { describe, it } from 'vitest'
import { eceq06, eqec06, g2icrs, icrs2g } from '../src/index.ts'
import { vvd } from './helpers.ts'

describe('Galactic coordinates', () => {
  it('icrs2g', () => {
    const dr = 5.9338074302227188048671087
    const dd = -1.1784870613579944551540570
    const [dl, db] = icrs2g(dr, dd)
    vvd(dl, 5.5850536063818546461558, 1e-14, 'eraIcrs2g', 'L')
    vvd(db, -0.7853981633974483096157, 1e-14, 'eraIcrs2g', 'B')
  })

  it('g2icrs', () => {
    const dl = 5.5850536063818546461558105
    const db = -0.7853981633974483096156608
    const [dr, dd] = g2icrs(dl, db)
    vvd(dr, 5.9338074302227188048671, 1e-14, 'eraG2icrs', 'R')
    vvd(dd, -1.1784870613579944551541, 1e-14, 'eraG2icrs', 'D')
  })
})

describe('ecliptic coordinates, IAU 2006', () => {
  it('eqec06', () => {
    const [dl, db] = eqec06(1234.5, 2440000.5, 1.234, 0.987)
    vvd(dl, 1.342509918994654619, 1e-14, 'eraEqec06', 'dl')
    vvd(db, 0.5926215259704608132, 1e-14, 'eraEqec06', 'db')
  })

  it('eceq06', () => {
    const [dr, dd] = eceq06(2456165.5, 0.401182685, 5.1, -0.9)
    vvd(dr, 5.533459733613627767, 1e-14, 'eraEceq06', 'dr')
    vvd(dd, -1.246542932554480576, 1e-14, 'eraEceq06', 'dd')
  })
})
