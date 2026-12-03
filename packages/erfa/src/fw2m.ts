// Translated from ERFA 2.0.1 eraFw2m (fw2m.c); see LICENSE.
import type { Mat3 } from './internal.ts'
import { ir } from './ir.ts'
import { rx } from './rx.ts'
import { rz } from './rz.ts'

/**
 * Form rotation matrix given the Fukushima-Williams angles.
 *
 * Notes:
 * 1. Naming the following points:
 *
 *          e = J2000.0 ecliptic pole,
 *          p = GCRS pole,
 *          E = ecliptic pole of date,
 *    and   P = CIP,
 *
 *    the four Fukushima-Williams angles are as follows:
 *
 *       gamb = gamma = epE
 *       phib = phi = pE
 *       psi = psi = pEP
 *       eps = epsilon = EP
 *
 * 2. The matrix representing the combined effects of frame bias, precession and nutation
 *    is:
 *
 *       NxPxB = R_1(-eps).R_3(-psi).R_1(phib).R_3(gamb)
 *
 * 3. The present function can construct three different matrices, depending on which
 *    angles are supplied as the arguments gamb, phib, psi and eps:
 *    - To obtain the nutation x precession x frame bias matrix, first generate the four
 *      precession angles known conventionally as gamma_bar, phi_bar, psi_bar and
 *      epsilon_A, then generate the nutation components Dpsi and Depsilon and add them to
 *      psi_bar and epsilon_A, and finally call the present function using those four
 *      angles as arguments.
 *    - To obtain the precession x frame bias matrix, generate the four precession angles
 *      and call the present function.
 *    - To obtain the frame bias matrix, generate the four precession angles for date
 *      J2000.0 and call the present function.
 *
 *    The nutation-only and precession-only matrices can if necessary be obtained by
 *    combining these three appropriately.
 *
 * References:
 * - Capitaine, N. & Wallace, P.T., 2006, Astron.Astrophys. 450, 855
 * - Hilton, J. et al., 2006, Celest.Mech.Dyn.Astron. 94, 351
 *
 * @param gamb F-W angle gamma_bar (radians)
 * @param phib F-W angle phi_bar (radians)
 * @param psi F-W angle psi (radians)
 * @param eps F-W angle epsilon (radians)
 * @returns r: rotation matrix
 */
export function fw2m(gamb: number, phib: number, psi: number, eps: number): Mat3 {
  // Construct the matrix.
  let r = ir()
  r = rz(gamb, r)
  r = rx(phib, r)
  r = rz(-psi, r)
  r = rx(-eps, r)

  return r
}
