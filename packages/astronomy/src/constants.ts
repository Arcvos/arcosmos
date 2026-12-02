// The constants units are defined from. Each is exact by definition, except G, which is
// measured and carries its standard uncertainty.
//
// Sources:
// - SI (2019): the speed of light is a defining constant.
// - IAU 2012 Resolution B2: the astronomical unit, exactly 149 597 870 700 m.
// - IAU 2015 Resolution B2: the parsec, exactly 648 000/pi au.
// - IAU 2015 Resolution B3 (Prsa et al. 2016, AJ 152, 41): nominal solar and planetary
//   values, used as units. They are conversion constants, not measurements of the Sun,
//   Earth or Jupiter.
// - CODATA 2018: the Newtonian constant of gravitation. CODATA 2022 gives the same value.
// - IAU: a Julian year is 365.25 days of 86 400 SI seconds.

/** Speed of light in vacuum, m/s. Exact (SI). */
export const SPEED_OF_LIGHT = 299_792_458

/** Astronomical unit, m. Exact (IAU 2012 B2). */
export const ASTRONOMICAL_UNIT = 149_597_870_700

/** Julian year, s: 365.25 days of 86 400 s. Exact (IAU). */
export const JULIAN_YEAR = 31_557_600

/** Light year, m: the distance light travels in a Julian year. Exact: 9 460 730 472 580 800 m. */
export const LIGHT_YEAR = SPEED_OF_LIGHT * JULIAN_YEAR

/**
 * Newtonian constant of gravitation, m^3 kg^-1 s^-2, with its one-sigma standard uncertainty
 * (CODATA 2018). Masses in kilograms divide a GM by it; mass ratios don't need it.
 */
export const GRAVITATIONAL_CONSTANT = { value: 6.674_30e-11, sigma: 0.000_15e-11 } as const

/** Nominal solar radius, m (IAU 2015 B3). */
export const NOMINAL_SOLAR_RADIUS = 6.957e8
/** Nominal solar luminosity, W (IAU 2015 B3). */
export const NOMINAL_SOLAR_LUMINOSITY = 3.828e26
/** Nominal total solar irradiance at 1 au, W/m^2 (IAU 2015 B3). The flux Earth receives. */
export const NOMINAL_SOLAR_IRRADIANCE = 1361
/** Nominal solar effective temperature, K (IAU 2015 B3). */
export const NOMINAL_SOLAR_TEMPERATURE = 5772
/** Nominal solar mass parameter GM, m^3/s^2 (IAU 2015 B3). */
export const NOMINAL_SOLAR_GM = 1.327_124_4e20

/** Nominal equatorial radius of Earth, m (IAU 2015 B3). */
export const NOMINAL_EARTH_RADIUS = 6.378_1e6
/** Nominal mass parameter GM of Earth, m^3/s^2 (IAU 2015 B3). */
export const NOMINAL_EARTH_GM = 3.986_004e14

/** Nominal equatorial radius of Jupiter, m (IAU 2015 B3). */
export const NOMINAL_JUPITER_RADIUS = 7.149_2e7
/** Nominal mass parameter GM of Jupiter, m^3/s^2 (IAU 2015 B3). */
export const NOMINAL_JUPITER_GM = 1.266_865_3e17
