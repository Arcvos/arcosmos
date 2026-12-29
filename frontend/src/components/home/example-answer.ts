// What the box on the home page holds before a request: part of the answer to
// GET /objects/Proxima Centauri, copied from the API on 2026-12-29 and shortened (3 of its 56
// identifiers, 7 of its 65 measurements, no object ids, relations, sources or metadata). It is in
// the page itself, so the page needs nothing of the API to render, and the box says it's an
// example. Its values are the catalogs' own: copy it again if the answer's shape changes.

/** The name it is the answer for, which the box opens with. */
export const EXAMPLE_NAME = "Proxima Centauri";

export const EXAMPLE_ANSWER = {
  data: {
    canonical_name: "Proxima Centauri",
    object_type: "star",
    position: {
      ra: 217.39232147200883,
      dec: -62.67607511676666,
      unit: "deg",
      frame: "ICRS",
      epoch: 2016,
      uncertainty: null,
      source: {
        catalog: "cns5",
        release: "2026-11-11",
      },
    },
    identifiers: [
      {
        identifier: "Proxima Cen",
        namespace: "name",
        sources: [
          {
            catalog: "nasa-exoplanet-archive",
            release: "2026-11-11",
            confidence: 1,
            method: "catalog_record",
          },
          {
            catalog: "simbad",
            release: "2026-10-14",
            confidence: 1,
            method: "simbad_identifier",
          },
        ],
      },
      {
        identifier: "GJ 551",
        namespace: "gj",
        sources: [
          {
            catalog: "cns5",
            release: "2026-11-11",
            confidence: 1,
            method: "catalog_record",
          },
          {
            catalog: "simbad",
            release: "2026-10-14",
            confidence: 1,
            method: "simbad_identifier",
          },
        ],
      },
      {
        identifier: "HIP 70890",
        namespace: "hip",
        sources: [
          {
            catalog: "nasa-exoplanet-archive",
            release: "2026-11-11",
            confidence: 1,
            method: "catalog_record",
          },
          {
            catalog: "cns5",
            release: "2026-11-11",
            confidence: 1,
            method: "catalog_record",
          },
          {
            catalog: "simbad",
            release: "2026-10-14",
            confidence: 1,
            method: "simbad_identifier",
          },
        ],
      },
    ],
    measurements: [
      {
        quantity: "parallax",
        value: 768.0665,
        unit: "mas",
        uncertainty: {
          kind: "symmetric",
          value: 0.0499,
        },
        quality: "A",
        reference: {
          bibcode: "2020yCat.1350....0G",
          url: "https://ui.adsabs.harvard.edu/abs/2020yCat.1350....0G",
        },
        source: {
          catalog: "simbad",
          release: "2026-10-14",
          record: "3379714",
        },
      },
      {
        quantity: "radial_velocity",
        value: -20.578199,
        unit: "km/s",
        uncertainty: {
          kind: "symmetric",
          value: 0.004684,
        },
        quality: "A",
        reference: {
          bibcode: "2020AJ....160..120J",
          url: "https://ui.adsabs.harvard.edu/abs/2020AJ....160..120J",
        },
        source: {
          catalog: "simbad",
          release: "2026-10-14",
          record: "3379714",
        },
      },
      {
        quantity: "spectral_type",
        value: "M5.5Ve",
        unit: null,
        uncertainty: null,
        quality: "C",
        reference: {
          bibcode: "1991AJ....101..662B",
          url: "https://ui.adsabs.harvard.edu/abs/1991AJ....101..662B",
        },
        source: {
          catalog: "simbad",
          release: "2026-10-14",
          record: "3379714",
        },
      },
      {
        quantity: "angular_diameter_limb_darkened",
        value: 1.103,
        unit: "mas",
        uncertainty: {
          kind: "symmetric",
          value: 0.007,
        },
        basis: "optical interferometry, H",
        note: "coefficients from a grid of atmospheres following method in 2015MNRAS.450.1879E",
        reference: {
          bibcode: "2019MNRAS.484.2674R",
          url: "https://ui.adsabs.harvard.edu/abs/2019MNRAS.484.2674R",
        },
        source: {
          catalog: "jmdc",
          release: "2026-11-19",
          record: "GJ 551",
        },
      },
      {
        quantity: "effective_temperature",
        value: 2900,
        unit: "K",
        uncertainty: {
          kind: "asymmetric",
          plus: 100,
          minus: -100,
        },
        reference: {
          bibcode: "2025A&A...700A..11M",
          label: "Suárez Mascareño et al. 2025",
          url: "https://ui.adsabs.harvard.edu/abs/2025A&A...700A..11M/abstract",
        },
        source: {
          catalog: "nasa-exoplanet-archive",
          release: "2026-11-11",
          record: "Proxima Cen",
        },
      },
      {
        quantity: "mass",
        value: 0.1221,
        unit: "M_sun",
        uncertainty: {
          kind: "asymmetric",
          plus: 0.0022,
          minus: -0.0022,
        },
        reference: {
          bibcode: "2025A&A...700A..11M",
          label: "Suárez Mascareño et al. 2025",
          url: "https://ui.adsabs.harvard.edu/abs/2025A&A...700A..11M/abstract",
        },
        source: {
          catalog: "nasa-exoplanet-archive",
          release: "2026-11-11",
          record: "Proxima Cen",
        },
      },
      {
        quantity: "magnitude_gaia_g",
        value: 9.022176,
        unit: "mag",
        uncertainty: null,
        basis: "all_source_photometry",
        source: {
          catalog: "gaia-dr4",
          release: "dr4-v1",
          record: "5853498713190525696",
        },
      },
    ],
    derived: [
      {
        quantity: "distance",
        value: 1.3019705975979945,
        unit: "pc",
        uncertainty: {
          kind: "symmetric",
          value: 0.00008458685910678297,
        },
        method: "parallax",
        inputs: [
          {
            quantity: "parallax",
            value: 768.0665,
            unit: "mas",
            uncertainty: {
              kind: "symmetric",
              value: 0.0499,
            },
            quality: "A",
            reference: {
              bibcode: "2020yCat.1350....0G",
              url: "https://ui.adsabs.harvard.edu/abs/2020yCat.1350....0G",
            },
            source: {
              catalog: "simbad",
              release: "2026-10-14",
              record: "3379714",
            },
          },
        ],
      },
    ],
  },
};
