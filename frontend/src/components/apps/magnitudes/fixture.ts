// The two lists as the local API gave them on 2026-12-20, trimmed to what the instrument reads:
// the 26 brightest stars in the sky (GET /stars/bright: the 20 and the spares, BRIGHT_SPARE) and
// the 36 rows nearest the Sun, its own first (GET /stars, by distance: NEAR_SPARE more than 20).
// For the tests of the lab interface and of the labs that use it. Both were read again with their
// positions on 2026-12-28, and gave the same values.
// Sirius's and Canopus's estimates are the ones the API gives from SIMBAD's V, which the local
// database lacks: computed on 2026-12-28 by its gaiaEstimate from their Hipparcos rows and
// SIMBAD's V (Ducati 2002: -1.46 and -0.74), at the distances below.
import type { BrightRow, NearRow } from "./model";

export const BRIGHT_ROWS = [
  {
    hip: 32349,
    object: { id: "fb8450f2-4c0e-4677-85a2-0f840e7bf3c9", canonical_name: "Sirius" },
    nearby_star: { catalog: "cns5", record: "1676" },
    position: { ra: 101.2885410520664, dec: -16.713143062644765 },
    distance_from_sun: {
      value: 2.6370612589330453,
      unit: "pc",
      uncertainty: { kind: "symmetric", value: 0.01098746549171755 },
    },
    photometry: {
      hp_mag: { value: -1.0876, uncertainty: { kind: "symmetric", value: 0.0024 } },
      gaia_estimate: {
        g_mag: {
          value: -1.50762508346168,
          uncertainty: { kind: "symmetric", value: 0.04772015934003794 },
          from: "v",
        },
        bp_rp: { value: -0.04163257200000001, uncertainty: { kind: "symmetric", value: 0.082 } },
        absolute_g_mag: {
          value: 1.3867738236811669,
          uncertainty: { kind: "symmetric", value: 0.04857027903638666 },
        },
      },
    },
  },
  {
    hip: 30438,
    object: { id: "c391af09-a9df-46e8-8149-3c694c05f9e2", canonical_name: "Canopus" },
    nearby_star: null,
    position: { ra: 95.98787789671694, dec: -52.69571786807983 },
    distance_from_sun: {
      value: 94.78672985781989,
      unit: "pc",
      uncertainty: { kind: "symmetric", value: 5.031333527998023 },
    },
    photometry: {
      hp_mag: { value: -0.5536, uncertainty: { kind: "symmetric", value: 0.0066 } },
      gaia_estimate: {
        g_mag: {
          value: -0.79723755784448,
          uncertainty: { kind: "symmetric", value: 0.04775396815897892 },
          from: "v",
        },
        bp_rp: { value: 0.272592353, uncertainty: { kind: "symmetric", value: 0.082 } },
        absolute_g_mag: {
          value: -5.680975259675923,
          uncertainty: { kind: "symmetric", value: 0.12476377055936032 },
        },
      },
    },
  },
  {
    hip: 91262,
    object: { id: "e892ce4e-906f-4f71-8e5d-f0144717db69", canonical_name: "Vega" },
    nearby_star: { catalog: "cns5", record: "4607" },
    position: { ra: 279.2341082481229, dec: 38.78299326196128 },
    distance_from_sun: {
      value: 7.678722260615834,
      unit: "pc",
      uncertainty: { kind: "symmetric", value: 0.021226599200043772 },
    },
    photometry: {
      hp_mag: { value: 0.0868, uncertainty: { kind: "symmetric", value: 0.0021 } },
      gaia_estimate: {
        g_mag: {
          value: 0.0632869457352,
          uncertainty: { kind: "symmetric", value: 0.024346251299620234 },
        },
        bp_rp: { value: -0.028868143, uncertainty: { kind: "symmetric", value: 0.082 } },
        absolute_g_mag: {
          value: 0.6368421485270116,
          uncertainty: { kind: "symmetric", value: 0.02507533083363828 },
        },
      },
    },
  },
  {
    hip: 69673,
    object: { id: "17ccf3c7-8467-4b3b-bf0d-f82b35fdb04b", canonical_name: "Arcturus" },
    nearby_star: { catalog: "cns5", record: "3517" },
    position: { ra: 213.91811407697244, dec: 19.187270460134823 },
    distance_from_sun: {
      value: 11.257458065968704,
      unit: "pc",
      uncertainty: { kind: "symmetric", value: 0.06843439553780369 },
    },
    photometry: {
      hp_mag: { value: 0.1114, uncertainty: { kind: "symmetric", value: 0.002 } },
      gaia_estimate: {
        g_mag: {
          value: -0.43250049584880007,
          uncertainty: { kind: "symmetric", value: 0.024438808387035695 },
        },
        bp_rp: { value: 1.416959588, uncertainty: { kind: "symmetric", value: 0.082 } },
        absolute_g_mag: {
          value: -0.689702185303992,
          uncertainty: { kind: "symmetric", value: 0.027776014406479557 },
        },
      },
    },
  },
  {
    hip: 71683,
    object: { id: "be1cf0cb-b9e3-46f9-a713-42b197a2655f", canonical_name: "Rigel Kentaurus" },
    nearby_star: { catalog: "cns5", record: "3627" },
    position: { ra: 219.9204081301028, dec: -60.83514521897498 },
    distance_from_sun: {
      value: 1.3474909718104888,
      unit: "pc",
      uncertainty: { kind: "symmetric", value: 0.0025420246867550855 },
    },
    photometry: {
      hp_mag: { value: 0.1373, uncertainty: { kind: "symmetric", value: 0.0472 } },
      gaia_estimate: {
        g_mag: {
          value: -0.16866424819999995,
          uncertainty: { kind: "symmetric", value: 0.05551110382900121 },
        },
        bp_rp: { value: 0.8241711769999999, uncertainty: { kind: "symmetric", value: 0.082 } },
        absolute_g_mag: {
          value: 4.183706431322524,
          uncertainty: { kind: "symmetric", value: 0.05566204805758276 },
        },
      },
    },
  },
  {
    hip: 24436,
    object: { id: "c8cfc7a5-c3b0-4a74-9450-391621f3c7d0", canonical_name: "Rigel" },
    nearby_star: null,
    position: { ra: 78.63446385441426, dec: -8.201639583845413 },
    distance_from_sun: {
      value: 264.55026455026456,
      unit: "pc",
      uncertainty: { kind: "symmetric", value: 23.79552644102909 },
    },
    photometry: {
      hp_mag: { value: 0.193, uncertainty: { kind: "symmetric", value: 0.0015 } },
      gaia_estimate: {
        g_mag: {
          value: 0.195519152,
          uncertainty: { kind: "symmetric", value: 0.08192373343543372 },
        },
        bp_rp: { value: 0.022026713, uncertainty: { kind: "symmetric", value: 0.082 } },
        absolute_g_mag: {
          value: -6.917021848813872,
          uncertainty: { kind: "symmetric", value: 0.21180290932440332 },
        },
      },
    },
  },
  {
    hip: 24608,
    object: { id: "13267926-24be-4245-baa5-eec1fed800db", canonical_name: "Capella" },
    nearby_star: { catalog: "cns5", record: "1318" },
    position: { ra: 79.17206465892026, dec: 45.999029047535174 },
    distance_from_sun: {
      value: 13.123359580052494,
      unit: "pc",
      uncertainty: { kind: "symmetric", value: 0.07922238066698356 },
    },
    photometry: {
      hp_mag: { value: 0.2385, uncertainty: { kind: "symmetric", value: 0.0023 } },
      gaia_estimate: {
        g_mag: {
          value: -0.10273946410000001,
          uncertainty: { kind: "symmetric", value: 0.025556717385117982 },
        },
        bp_rp: { value: 0.9852028729999999, uncertainty: { kind: "symmetric", value: 0.082 } },
        absolute_g_mag: {
          value: -0.6929646074019981,
          uncertainty: { kind: "symmetric", value: 0.028722497829752548 },
        },
      },
    },
  },
  {
    hip: 7588,
    object: { id: "6d3620ea-e9bb-4466-ac47-4dce24312dda", canonical_name: "Achernar" },
    nearby_star: null,
    position: { ra: 24.42813207953872, dec: -57.23665984847916 },
    distance_from_sun: {
      value: 42.75331338178709,
      unit: "pc",
      uncertainty: { kind: "symmetric", value: 1.0418721089191378 },
    },
    photometry: {
      hp_mag: { value: 0.4233, uncertainty: { kind: "symmetric", value: 0.0024 } },
      gaia_estimate: {
        g_mag: {
          value: 0.4649890880624,
          uncertainty: { kind: "symmetric", value: 0.02447014504049337 },
        },
        bp_rp: { value: -0.23505332700000003, uncertainty: { kind: "symmetric", value: 0.082 } },
        absolute_g_mag: {
          value: -2.689859802891834,
          uncertainty: { kind: "symmetric", value: 0.058301329713722344 },
        },
      },
    },
  },
  {
    hip: 37279,
    object: { id: "24550e79-f225-43bf-a524-843cc3e08b9c", canonical_name: "Procyon" },
    nearby_star: { catalog: "cns5", record: "1895" },
    position: { ra: 114.82724201808722, dec: 5.227507577481227 },
    distance_from_sun: {
      value: 3.5141973573235874,
      unit: "pc",
      uncertainty: { kind: "symmetric", value: 0.015560474663437308 },
    },
    photometry: {
      hp_mag: { value: 0.4607, uncertainty: { kind: "symmetric", value: 0.0017 } },
      gaia_estimate: {
        g_mag: {
          value: 0.26588195568640005,
          uncertainty: { kind: "symmetric", value: 0.024935560982591327 },
        },
        bp_rp: { value: 0.588588657, uncertainty: { kind: "symmetric", value: 0.082 } },
        absolute_g_mag: {
          value: 2.5367512165750195,
          uncertainty: { kind: "symmetric", value: 0.026725103531936235 },
        },
      },
    },
  },
  {
    hip: 27989,
    object: { id: "ef957432-56ce-418c-b315-f03357c83dac", canonical_name: "Betelgeuse" },
    nearby_star: null,
    position: { ra: 88.79287148995971, dec: 7.407036532062891 },
    distance_from_sun: {
      value: 172.41379310344828,
      unit: "pc",
      uncertainty: { kind: "symmetric", value: 11.890606420927467 },
    },
    photometry: {
      hp_mag: { value: 0.4997, uncertainty: { kind: "symmetric", value: 0.0234 } },
      gaia_estimate: {
        g_mag: {
          value: -0.5850545279999999,
          uncertainty: { kind: "symmetric", value: 0.08518690098835618 },
        },
        bp_rp: { value: 2.501271168, uncertainty: { kind: "symmetric", value: 0.082 } },
        absolute_g_mag: {
          value: -6.7679145601853135,
          uncertainty: { kind: "symmetric", value: 0.17229011189120289 },
        },
      },
    },
  },
  {
    hip: 68702,
    object: { id: "3d263f58-9173-438e-8a62-97d1cbba308f", canonical_name: "Agena" },
    nearby_star: null,
    position: { ra: 210.9560192034163, dec: -60.372978868942 },
    distance_from_sun: {
      value: 120.1923076923077,
      unit: "pc",
      uncertainty: { kind: "symmetric", value: 7.2230954142011825 },
    },
    photometry: {
      hp_mag: { value: 0.5366, uncertainty: { kind: "symmetric", value: 0.0013 } },
      gaia_estimate: {
        g_mag: {
          value: 0.6096691169632,
          uncertainty: { kind: "symmetric", value: 0.025310599061680584 },
        },
        bp_rp: { value: -0.33970937500000004, uncertainty: { kind: "symmetric", value: 0.082 } },
        absolute_g_mag: {
          value: -4.789714251583179,
          uncertainty: { kind: "symmetric", value: 0.1329290411149019 },
        },
      },
    },
  },
  {
    hip: 60718,
    object: { id: "f776eb48-ae9d-4035-a82f-68a782cc456d", canonical_name: "Acrux" },
    nearby_star: null,
    position: { ra: 186.64975587715548, dec: -63.099056744828914 },
    distance_from_sun: {
      value: 98.71668311944718,
      unit: "pc",
      uncertainty: { kind: "symmetric", value: 4.872491763052674 },
    },
    photometry: {
      hp_mag: { value: 0.6739, uncertainty: { kind: "symmetric", value: 0.0008 } },
      gaia_estimate: {
        g_mag: {
          value: 0.7522032194064001,
          uncertainty: { kind: "symmetric", value: 0.024745556814705204 },
        },
        bp_rp: { value: -0.35286466800000005, uncertainty: { kind: "symmetric", value: 0.082 } },
        absolute_g_mag: {
          value: -4.219749553792198,
          uncertainty: { kind: "symmetric", value: 0.10999979242423934 },
        },
      },
    },
  },
  {
    hip: 97649,
    object: { id: "6861deb8-83c8-4127-a9f6-96c6aa25d60c", canonical_name: "Altair" },
    nearby_star: { catalog: "cns5", record: "4912" },
    position: { ra: 297.69450818881256, dec: 8.867384731170645 },
    distance_from_sun: {
      value: 5.12952038984355,
      unit: "pc",
      uncertainty: { kind: "symmetric", value: 0.014997828274997812 },
    },
    photometry: {
      hp_mag: { value: 0.8273, uncertainty: { kind: "symmetric", value: 0.0011 } },
      gaia_estimate: {
        g_mag: {
          value: 0.7151987627728,
          uncertainty: { kind: "symmetric", value: 0.02451264123903729 },
        },
        bp_rp: { value: 0.32192375300000003, uncertainty: { kind: "symmetric", value: 0.082 } },
        absolute_g_mag: {
          value: 2.164814960392823,
          uncertainty: { kind: "symmetric", value: 0.025321522343028 },
        },
      },
    },
  },
  {
    hip: 65474,
    object: { id: "410366b1-73d6-4832-94bd-1e38a67e06b2", canonical_name: "Spica" },
    nearby_star: null,
    position: { ra: 201.2983522842723, dec: -11.161244938592992 },
    distance_from_sun: {
      value: 76.5696784073507,
      unit: "pc",
      uncertainty: { kind: "symmetric", value: 4.104040955983574 },
    },
    photometry: {
      hp_mag: { value: 0.8891, uncertainty: { kind: "symmetric", value: 0.0022 } },
      gaia_estimate: {
        g_mag: {
          value: 0.9639113302,
          uncertainty: { kind: "symmetric", value: 0.024519122922833727 },
        },
        bp_rp: { value: -0.33970937500000004, uncertainty: { kind: "symmetric", value: 0.082 } },
        absolute_g_mag: {
          value: -3.4563727851047243,
          uncertainty: { kind: "symmetric", value: 0.11894290500860702 },
        },
      },
    },
  },
  {
    hip: 80763,
    object: { id: "c606e067-be18-43ed-a346-0d2927627a59", canonical_name: "Antares" },
    nearby_star: null,
    position: { ra: 247.35194829095929, dec: -26.43194598227583 },
    distance_from_sun: {
      value: 169.77928692699493,
      unit: "pc",
      uncertainty: { kind: "symmetric", value: 28.82500626943887 },
    },
    photometry: {
      hp_mag: { value: 0.9757, uncertainty: { kind: "symmetric", value: 0.0055 } },
      gaia_estimate: {
        g_mag: {
          value: 0.05862418920000001,
          uncertainty: { kind: "symmetric", value: 0.02669683414226729 },
        },
        bp_rp: { value: 2.9936537000000003, uncertainty: { kind: "symmetric", value: 0.082 } },
        absolute_g_mag: {
          value: -6.090799336864492,
          uncertainty: { kind: "symmetric", value: 0.3696363816975428 },
        },
      },
    },
  },
  {
    hip: 21421,
    object: { id: "193c26c5-b46d-4d1d-9bff-2e4b339f3b01", canonical_name: "Aldebaran" },
    nearby_star: { catalog: "cns5", record: "1142" },
    position: { ra: 68.98000194085509, dec: 16.509761580557992 },
    distance_from_sun: {
      value: 20.43318348998774,
      unit: "pc",
      uncertainty: { kind: "symmetric", value: 0.32148654040234087 },
    },
    photometry: {
      hp_mag: { value: 1.0024, uncertainty: { kind: "symmetric", value: 0.0026 } },
      gaia_estimate: {
        g_mag: {
          value: 0.2963049465455999,
          uncertainty: { kind: "symmetric", value: 0.024759032987572458 },
        },
        bp_rp: { value: 1.884359873, uncertainty: { kind: "symmetric", value: 0.082 } },
        absolute_g_mag: {
          value: -1.255375228375549,
          uncertainty: { kind: "symmetric", value: 0.04219306888636459 },
        },
      },
    },
  },
  {
    hip: 62434,
    object: { id: "d8f09a50-e9d4-4505-98c7-8fc1422284b3", canonical_name: "Mimosa" },
    nearby_star: null,
    position: { ra: 191.93049350271724, dec: -59.688732668040146 },
    distance_from_sun: {
      value: 85.39709649871904,
      unit: "pc",
      uncertainty: { kind: "symmetric", value: 7.1468108086033 },
    },
    photometry: {
      hp_mag: { value: 1.1537, uncertainty: { kind: "symmetric", value: 0.001 } },
      gaia_estimate: {
        g_mag: {
          value: 1.2298196178543999,
          uncertainty: { kind: "symmetric", value: 0.024331927572130176 },
        },
        bp_rp: { value: -0.36603624700000004, uncertainty: { kind: "symmetric", value: 0.082 } },
        absolute_g_mag: {
          value: -3.4273959067837847,
          uncertainty: { kind: "symmetric", value: 0.18335037363678836 },
        },
      },
    },
  },
  {
    hip: 113368,
    object: { id: "051a484f-2fac-413f-8481-0e1fdfa06c13", canonical_name: "Fomalhaut" },
    nearby_star: { catalog: "cns5", record: "5665" },
    position: { ra: 344.4117729896118, dec: -29.621836802955258 },
    distance_from_sun: {
      value: 7.7035667514059005,
      unit: "pc",
      uncertainty: { kind: "symmetric", value: 0.027892122125882237 },
    },
    photometry: {
      hp_mag: { value: 1.1808, uncertainty: { kind: "symmetric", value: 0.0006 } },
      gaia_estimate: {
        g_mag: {
          value: 1.0987023344,
          uncertainty: { kind: "symmetric", value: 0.024567695611275107 },
        },
        bp_rp: { value: 0.185635392, uncertainty: { kind: "symmetric", value: 0.082 } },
        absolute_g_mag: {
          value: 1.665243083991934,
          uncertainty: { kind: "symmetric", value: 0.025795073916843613 },
        },
      },
    },
  },
  {
    hip: 71681,
    object: { id: "35509f81-c4b4-43c7-ad06-a312781b91f4", canonical_name: "Toliman" },
    nearby_star: null,
    position: { ra: 219.91412459936643, dec: -60.83948046402479 },
    distance_from_sun: {
      value: 1.3474909718104888,
      unit: "pc",
      uncertainty: { kind: "symmetric", value: 0.0025420246867550855 },
    },
    photometry: {
      hp_mag: { value: 1.2429, uncertainty: { kind: "symmetric", value: 0.1154 } },
      gaia_estimate: {
        g_mag: {
          value: 0.8568280999999999,
          uncertainty: { kind: "symmetric", value: 0.11822378320124256 },
        },
        bp_rp: { value: 1.0419406080000002, uncertainty: { kind: "symmetric", value: 0.082 } },
        absolute_g_mag: {
          value: 5.209198779522524,
          uncertainty: { kind: "symmetric", value: 0.1182947330191201 },
        },
      },
    },
  },
  {
    hip: 37826,
    object: { id: "d38d5e2c-767e-40e8-9fb7-95a51a5fda99", canonical_name: "Pollux" },
    nearby_star: { catalog: "cns5", record: "1912" },
    position: { ra: 116.33068294019498, dec: 28.02631021860563 },
    distance_from_sun: {
      value: 10.358400662937642,
      unit: "pc",
      uncertainty: { kind: "symmetric", value: 0.028970045359365686 },
    },
    photometry: {
      hp_mag: { value: 1.2947, uncertainty: { kind: "symmetric", value: 0.0006 } },
      gaia_estimate: {
        g_mag: {
          value: 0.8684228302408,
          uncertainty: { kind: "symmetric", value: 0.02428168938768226 },
        },
        bp_rp: { value: 1.1430425130000001, uncertainty: { kind: "symmetric", value: 0.082 } },
        absolute_g_mag: {
          value: 0.7919593026541657,
          uncertainty: { kind: "symmetric", value: 0.02502964328730199 },
        },
      },
    },
  },
  {
    hip: 102098,
    object: { id: "ab7937db-cc80-48ff-909d-80ae3683b991", canonical_name: "Deneb" },
    nearby_star: null,
    position: { ra: 310.3579728128913, dec: 45.28033431497014 },
    distance_from_sun: {
      value: 432.9004329004329,
      unit: "pc",
      uncertainty: { kind: "symmetric", value: 59.96889113772231 },
    },
    photometry: {
      hp_mag: { value: 1.2966, uncertainty: { kind: "symmetric", value: 0.0021 } },
      gaia_estimate: {
        g_mag: {
          value: 1.2355967234624,
          uncertainty: { kind: "symmetric", value: 0.024421810417185535 },
        },
        bp_rp: { value: 0.185635392, uncertainty: { kind: "symmetric", value: 0.082 } },
        absolute_g_mag: {
          value: -6.946343377076877,
          uncertainty: { kind: "symmetric", value: 0.3017997671092164 },
        },
      },
    },
  },
  {
    hip: 49669,
    object: { id: "8ddd0f46-7f99-4dc9-8347-b0f9874b0831", canonical_name: "Regulus" },
    nearby_star: { catalog: "cns5", record: "2491" },
    position: { ra: 152.0935804213877, dec: 11.96719519032496 },
    distance_from_sun: {
      value: 24.313153415998052,
      unit: "pc",
      uncertainty: { kind: "symmetric", value: 0.2068953001604502 },
    },
    photometry: {
      hp_mag: { value: 1.3232, uncertainty: { kind: "symmetric", value: 0.0006 } },
      gaia_estimate: {
        g_mag: {
          value: 1.3350558919456,
          uncertainty: { kind: "symmetric", value: 0.024969248458583688 },
        },
        bp_rp: { value: -0.1443343, uncertainty: { kind: "symmetric", value: 0.082 } },
        absolute_g_mag: {
          value: -0.5941505605085247,
          uncertainty: { kind: "symmetric", value: 0.03106305704808598 },
        },
      },
    },
  },
  {
    hip: 33579,
    object: { id: "7d9648dd-6c77-4122-8de1-0257e5a20b72", canonical_name: "Adhara" },
    nearby_star: null,
    position: { ra: 104.65644414730376, dec: -28.97208938784479 },
    distance_from_sun: {
      value: 124.22360248447204,
      unit: "pc",
      uncertainty: { kind: "symmetric", value: 2.160410477990818 },
    },
    photometry: {
      hp_mag: { value: 1.416, uncertainty: { kind: "symmetric", value: 0.0005 } },
      gaia_estimate: {
        g_mag: {
          value: 1.4803946701711999,
          uncertainty: { kind: "symmetric", value: 0.0243138675135345 },
        },
        bp_rp: { value: -0.27417720000000007, uncertainty: { kind: "symmetric", value: 0.082 } },
        absolute_g_mag: {
          value: -3.9906259279894565,
          uncertainty: { kind: "symmetric", value: 0.04491480330804119 },
        },
      },
    },
  },
  {
    hip: 85927,
    object: { id: "b9e4ca45-946f-42a2-9724-eaa6055e3ebf", canonical_name: "Shaula" },
    nearby_star: null,
    position: { ra: 263.40219318199655, dec: -37.103748685815525 },
    distance_from_sun: {
      value: 175.13134851138355,
      unit: "pc",
      uncertainty: { kind: "symmetric", value: 23.00324192356176 },
    },
    photometry: {
      hp_mag: { value: 1.5244, uncertainty: { kind: "symmetric", value: 0.0029 } },
      gaia_estimate: {
        g_mag: {
          value: 1.5974691169632,
          uncertainty: { kind: "symmetric", value: 0.02459111464221199 },
        },
        bp_rp: { value: -0.326570368, uncertainty: { kind: "symmetric", value: 0.082 } },
        absolute_g_mag: {
          value: -4.619350341807559,
          uncertainty: { kind: "symmetric", value: 0.28627780601858654 },
        },
      },
    },
  },
  {
    hip: 25336,
    object: { id: "8d8f7b11-2e69-4dc3-ac65-6ed24ac015cb", canonical_name: "Bellatrix" },
    nearby_star: null,
    position: { ra: 81.28278339338858, dec: 6.3497345714778675 },
    distance_from_sun: {
      value: 77.39938080495357,
      unit: "pc",
      uncertainty: { kind: "symmetric", value: 3.1151453574749115 },
    },
    photometry: {
      hp_mag: { value: 1.5493, uncertainty: { kind: "symmetric", value: 0.0008 } },
      gaia_estimate: {
        g_mag: {
          value: 1.6193261634048,
          uncertainty: { kind: "symmetric", value: 0.024431399788206742 },
        },
        bp_rp: { value: -0.300341212, uncertainty: { kind: "symmetric", value: 0.082 } },
        absolute_g_mag: {
          value: -2.8243612682998744,
          uncertainty: { kind: "symmetric", value: 0.0907473436286523 },
        },
      },
    },
  },
  {
    hip: 36850,
    object: { id: "93f701ce-fd12-44d3-a0fb-a94176e9b84f", canonical_name: "Castor" },
    nearby_star: { catalog: "cns5", record: "1879" },
    position: { ra: 113.65001967585451, dec: 31.888635107905028 },
    distance_from_sun: {
      value: 15.595757953836555,
      unit: "pc",
      uncertainty: { kind: "symmetric", value: 0.9121037480799606 },
    },
    photometry: {
      hp_mag: { value: 1.5811, uncertainty: { kind: "symmetric", value: 0.0009 } },
      gaia_estimate: {
        g_mag: {
          value: 1.5433964410992,
          uncertainty: { kind: "symmetric", value: 0.02420023970691741 },
        },
        bp_rp: { value: 0.047376425000000014, uncertainty: { kind: "symmetric", value: 0.082 } },
        absolute_g_mag: {
          value: 0.5783640095097355,
          uncertainty: { kind: "symmetric", value: 0.1292818092612942 },
        },
      },
    },
  },
] as unknown as BrightRow[];

export const NEAR_ROWS = [
  {
    source: {
      catalog: "cns5",
      record: "0",
    },
    object: {
      id: "247d3a66-cea5-4509-aca7-af23798e0a4f",
      canonical_name: "Sun",
      object_type: "star",
    },
    designations: {
      cns5: 0,
      gj: "Sun",
      component: null,
      hip: null,
      gaia_dr3: null,
    },
    position: null,
    distance_from_sun: {
      value: 0,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0,
      },
    },
    photometry: {
      g_mag: null,
      bp_rp: null,
      absolute_g_mag: null,
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "3591",
    },
    object: {
      id: "5f8e1019-8e42-4940-ab91-f22a66261b5f",
      canonical_name: "Proxima Centauri",
      object_type: "star",
    },
    designations: {
      cns5: 3591,
      gj: "551",
      component: "C",
      hip: 70890,
      gaia_dr3: "5853498713190525696",
    },
    position: {
      ra: 217.39232147200883,
      dec: -62.67607511676666,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 1.3019705311704333,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 9.52682440258794e-5,
      },
    },
    photometry: {
      g_mag: {
        value: 8.984749,
        uncertainty: {
          kind: "symmetric",
          value: 0.0007106101648401099,
        },
      },
      bp_rp: {
        value: 3.8045807,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 13.411743227437078,
        uncertainty: {
          kind: "symmetric",
          value: 0.0007281575320508472,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "3627",
    },
    object: {
      id: "be1cf0cb-b9e3-46f9-a713-42b197a2655f",
      canonical_name: "Rigel Kentaurus",
      object_type: "star",
    },
    designations: {
      cns5: 3627,
      gj: "559",
      component: "AB",
      hip: 71683,
      gaia_dr3: null,
    },
    position: {
      ra: 219.9204081301028,
      dec: -60.83514521897498,
      epoch: 1991.25,
    },
    distance_from_sun: {
      value: 1.3248367181601524,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.007213840475417842,
      },
    },
    photometry: {
      g_mag: null,
      bp_rp: null,
      absolute_g_mag: null,
      g_mag_from_hip: {
        value: -0.15340459131661227,
        uncertainty: {
          kind: "symmetric",
          value: 0.0945361778140068,
        },
      },
      g_rp_from_hip: {
        value: 0.49216332456974893,
        uncertainty: {
          kind: "symmetric",
          value: 0.1471417305381334,
        },
      },
      absolute_g_mag_from_hip: {
        value: 4.235783627778588,
        uncertainty: {
          kind: "symmetric",
          value: 0.09527272471958637,
        },
      },
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "4449",
    },
    object: {
      id: "09218ba1-f15c-4001-b8aa-89e0ad91264f",
      canonical_name: "Barnard's star",
      object_type: "star",
    },
    designations: {
      cns5: 4449,
      gj: "699",
      component: null,
      hip: 87937,
      gaia_dr3: "4472832130942575872",
    },
    position: {
      ra: 269.44850252543836,
      dec: 4.739420051112412,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 1.8280727329061988,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.0001517790233431294,
      },
    },
    photometry: {
      g_mag: {
        value: 8.1939745,
        uncertainty: {
          kind: "symmetric",
          value: 0.0006986786475473645,
        },
      },
      bp_rp: {
        value: 2.8336967,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 11.884007145660206,
        uncertainty: {
          kind: "symmetric",
          value: 0.0007215652987331619,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "2653",
    },
    object: {
      id: "fa51d345-8e59-4675-b06e-dfd0fbf7fa75",
      canonical_name: "Luhman 16",
      object_type: "multiple_star",
    },
    designations: {
      cns5: 2653,
      gj: "11551",
      component: "AB",
      hip: null,
      gaia_dr3: null,
    },
    position: {
      ra: 162.314706,
      dec: -53.3183847,
      epoch: 2000,
    },
    distance_from_sun: {
      value: 1.9979620396968132,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.0004391037543276395,
      },
    },
    photometry: {
      g_mag: null,
      bp_rp: null,
      absolute_g_mag: null,
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "2194",
    },
    object: {
      id: "11a9991d-b4ee-4229-962a-1e1ffb059775",
      canonical_name: "WISE 0855-0714",
      object_type: "brown_dwarf",
    },
    designations: {
      cns5: 2194,
      gj: "11286",
      component: null,
      hip: null,
      gaia_dr3: null,
    },
    position: {
      ra: 133.7947598,
      dec: -7.2451456,
      epoch: 2000,
    },
    distance_from_sun: {
      value: 2.277904328018223,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.012453235506249967,
      },
    },
    photometry: {
      g_mag: null,
      bp_rp: null,
      absolute_g_mag: null,
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "2674",
    },
    object: {
      id: "6188ace7-f96f-490e-bdde-bb5a82f222c8",
      canonical_name: "Wolf 359",
      object_type: "star",
    },
    designations: {
      cns5: 2674,
      gj: "406",
      component: null,
      hip: null,
      gaia_dr3: "3864972938605115520",
    },
    position: {
      ra: 164.10319030755974,
      dec: 7.002726940984864,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 2.408597252748958,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.00044349143963202915,
      },
    },
    photometry: {
      g_mag: {
        value: 11.038391,
        uncertainty: {
          kind: "symmetric",
          value: 0.0015020814290692371,
        },
      },
      bp_rp: {
        value: 4.184837,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 14.129570066698918,
        uncertainty: {
          kind: "symmetric",
          value: 0.0015543849727864627,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "2696",
    },
    object: {
      id: "a1c96bba-5d7c-49c4-afbe-8485122d560d",
      canonical_name: "Lalande 21185",
      object_type: "star",
    },
    designations: {
      cns5: 2696,
      gj: "411",
      component: null,
      hip: 54035,
      gaia_dr3: "762815470562110464",
    },
    position: {
      ra: 165.83095967577933,
      dec: 35.948653032660104,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 2.545926623148297,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.00023707026518401904,
      },
    },
    photometry: {
      g_mag: {
        value: 6.551172,
        uncertainty: {
          kind: "symmetric",
          value: 0.0005221671405815493,
        },
      },
      bp_rp: {
        value: 2.2156086,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 9.521942587113735,
        uncertainty: {
          kind: "symmetric",
          value: 0.000559950162956055,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "1676",
    },
    object: {
      id: "fb8450f2-4c0e-4677-85a2-0f840e7bf3c9",
      canonical_name: "Sirius",
      object_type: "star",
    },
    designations: {
      cns5: 1676,
      gj: "244",
      component: "A",
      hip: 32349,
      gaia_dr3: null,
    },
    position: {
      ra: 101.2885410520664,
      dec: -16.713143062644765,
      epoch: 1991.25,
    },
    distance_from_sun: {
      value: 2.63706131835522,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.010987465986889287,
      },
    },
    photometry: {
      g_mag: null,
      bp_rp: null,
      absolute_g_mag: null,
      g_mag_from_hip: {
        value: -1.063531480944323,
        uncertainty: {
          kind: "symmetric",
          value: 0.08194515854120255,
        },
      },
      g_rp_from_hip: {
        value: 0.006585664343293107,
        uncertainty: {
          kind: "symmetric",
          value: 0.1311736603695266,
        },
      },
      absolute_g_mag_from_hip: {
        value: 1.830867377267687,
        uncertainty: {
          kind: "symmetric",
          value: 0.08244311620909159,
        },
      },
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "1675",
    },
    object: {
      id: "b6dc7eb6-73e8-4f7e-9272-0d7f923fb676",
      canonical_name: "Sirius B",
      object_type: "star",
    },
    designations: {
      cns5: 1675,
      gj: "244",
      component: "B",
      hip: null,
      gaia_dr3: "2947050466531873024",
    },
    position: {
      ra: 101.28662552099249,
      dec: -16.720932526023173,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 2.670151459769402,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.0018638417773036789,
      },
    },
    photometry: {
      g_mag: {
        value: 8.524133,
        uncertainty: {
          kind: "symmetric",
          value: 0.001747320256337465,
        },
      },
      bp_rp: {
        value: -0.278427,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 11.39145351662943,
        uncertainty: {
          kind: "symmetric",
          value: 0.0023131417843534393,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "425",
    },
    object: {
      id: "23c7a37f-222b-4708-af29-531390f1f6f7",
      canonical_name: "UV Cet",
      object_type: "star",
    },
    designations: {
      cns5: 425,
      gj: "65",
      component: "B",
      hip: null,
      gaia_dr3: "5140693571158946048",
    },
    position: {
      ra: 24.771674208211856,
      dec: -17.947682860008488,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 2.674910296032687,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.003996106318426364,
      },
    },
    photometry: {
      g_mag: {
        value: 10.817838,
        uncertainty: {
          kind: "symmetric",
          value: 0.002016822788600924,
        },
      },
      bp_rp: {
        value: 3.828554,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 13.681291888010463,
        uncertainty: {
          kind: "symmetric",
          value: 0.0038198393017851136,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "424",
    },
    object: {
      id: "61860af6-b6b2-4e67-89ec-cfc4c8b56875",
      canonical_name: "BL Cet",
      object_type: "star",
    },
    designations: {
      cns5: 424,
      gj: "65",
      component: "A",
      hip: null,
      gaia_dr3: "5140693571158739840",
    },
    position: {
      ra: 24.771554293454546,
      dec: -17.948299887129313,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 2.7032141751113237,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.0019729890566611546,
      },
    },
    photometry: {
      g_mag: {
        value: 10.507542,
        uncertainty: {
          kind: "symmetric",
          value: 0.0007544402933236169,
        },
      },
      bp_rp: {
        value: 3.752956,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 13.34813971937147,
        uncertainty: {
          kind: "symmetric",
          value: 0.0017552918993105106,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "4678",
    },
    object: {
      id: "8a186142-e7dd-48c2-9cb0-16018ed6d11a",
      canonical_name: "Ross 154",
      object_type: "star",
    },
    designations: {
      cns5: 4678,
      gj: "729",
      component: null,
      hip: 92403,
      gaia_dr3: "4075141768785646848",
    },
    position: {
      ra: 282.4587890175222,
      dec: -23.83709744872712,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 2.9754897778664717,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.00031564441299794353,
      },
    },
    photometry: {
      g_mag: {
        value: 9.126414,
        uncertainty: {
          kind: "symmetric",
          value: 0.0008803174577502594,
        },
      },
      bp_rp: {
        value: 2.834036,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 11.758621686958648,
        uncertainty: {
          kind: "symmetric",
          value: 0.0009099567859401797,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "5844",
    },
    object: {
      id: "f2101efc-04e5-4a3b-b6d9-eed5c7251bdb",
      canonical_name: "Ross 248",
      object_type: "star",
    },
    designations: {
      cns5: 5844,
      gj: "905",
      component: null,
      hip: null,
      gaia_dr3: "1926461164913660160",
    },
    position: {
      ra: 355.4800152581559,
      dec: 44.170375700747755,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 3.1592062186366694,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.0004951234547612347,
      },
    },
    photometry: {
      g_mag: {
        value: 10.379277,
        uncertainty: {
          kind: "symmetric",
          value: 0.0007145267268065569,
        },
      },
      bp_rp: {
        value: 3.529414,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 12.881387121989157,
        uncertainty: {
          kind: "symmetric",
          value: 0.0007914337675729297,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "905",
    },
    object: {
      id: "c562c945-5a30-4575-9990-807dbc9b825a",
      canonical_name: "Ran",
      object_type: "star",
    },
    designations: {
      cns5: 905,
      gj: "144.0",
      component: null,
      hip: 16537,
      gaia_dr3: "5164707970261890560",
    },
    position: {
      ra: 53.22829341517546,
      dec: -9.458168216292322,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 3.219810408490127,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.0016118254504706101,
      },
    },
    photometry: {
      g_mag: {
        value: 3.465752,
        uncertainty: {
          kind: "symmetric",
          value: 0.0013641900490609393,
        },
      },
      bp_rp: {
        value: 1.1402977,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 5.9266005001709505,
        uncertainty: {
          kind: "symmetric",
          value: 0.0017443197535058727,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "5688",
    },
    object: {
      id: "e4cf6789-ffd6-4872-9996-3118bc770017",
      canonical_name: "Lacaille 9352",
      object_type: "star",
    },
    designations: {
      cns5: 5688,
      gj: "887",
      component: null,
      hip: 114046,
      gaia_dr3: "6553614253923452800",
    },
    position: {
      ra: 346.5039166796005,
      dec: -35.8471642082214,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 3.287714635757403,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.0002465487231488637,
      },
    },
    photometry: {
      g_mag: {
        value: 6.5220323,
        uncertainty: {
          kind: "symmetric",
          value: 0.0006225751637210143,
        },
      },
      bp_rp: {
        value: 2.0982853,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 8.937561725085445,
        uncertainty: {
          kind: "symmetric",
          value: 0.0006435191743721108,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "2890",
    },
    object: {
      id: "e69c6890-93cf-45eb-9e64-bbf42e6a2025",
      canonical_name: "Ross 128",
      object_type: "star",
    },
    designations: {
      cns5: 2890,
      gj: "447",
      component: null,
      hip: 57548,
      gaia_dr3: "3796072592206250624",
    },
    position: {
      ra: 176.93768799004127,
      dec: 0.7991199702364985,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 3.3742440071111126,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.0003856942564306447,
      },
    },
    photometry: {
      g_mag: {
        value: 9.601,
        uncertainty: {
          kind: "symmetric",
          value: 0.0007979643270010765,
        },
      },
      bp_rp: {
        value: 3.033259,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 11.960117573894241,
        uncertainty: {
          kind: "symmetric",
          value: 0.000835676828310826,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "5586",
    },
    object: {
      id: "bcc9d76f-05d1-4ad6-883a-9d858af2bbdb",
      canonical_name: "EZ Aqr",
      object_type: "star",
    },
    designations: {
      cns5: 5586,
      gj: "866",
      component: "ABC",
      hip: null,
      gaia_dr3: null,
    },
    position: {
      ra: 339.650693945,
      dec: -15.28964705186,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 3.4059945504087192,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.010440718989672504,
      },
    },
    photometry: {
      g_mag: null,
      bp_rp: null,
      absolute_g_mag: null,
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "5218",
    },
    object: {
      id: "8a63ef0c-2a77-483c-b854-289b3d24a044",
      canonical_name: "61 Cyg B",
      object_type: "star",
    },
    designations: {
      cns5: 5218,
      gj: "820",
      component: "B",
      hip: 104217,
      gaia_dr3: "1872046574983497216",
    },
    position: {
      ra: 316.753662752556,
      dec: 38.75607277205679,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 3.4964380683468383,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.00040487893719422854,
      },
    },
    photometry: {
      g_mag: {
        value: 5.4506445,
        uncertainty: {
          kind: "symmetric",
          value: 0.0004424983953618887,
        },
      },
      bp_rp: {
        value: 1.7153406,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 7.732515299600376,
        uncertainty: {
          kind: "symmetric",
          value: 0.0005089523755051503,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "5217",
    },
    object: {
      id: "32683c39-4a84-43d9-a650-674ed0c6d654",
      canonical_name: "61 Cyg A",
      object_type: "star",
    },
    designations: {
      cns5: 5217,
      gj: "820",
      component: "A",
      hip: 104214,
      gaia_dr3: "1872046609345556480",
    },
    position: {
      ra: 316.7484792940004,
      dec: 38.76386244649797,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 3.4965652573897277,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.0008392034441747661,
      },
    },
    photometry: {
      g_mag: {
        value: 4.766713,
        uncertainty: {
          kind: "symmetric",
          value: 0.0006282216401914759,
        },
      },
      bp_rp: {
        value: 1.4625896,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 7.0485048099346805,
        uncertainty: {
          kind: "symmetric",
          value: 0.0008162605324626694,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "1895",
    },
    object: {
      id: "24550e79-f225-43bf-a524-843cc3e08b9c",
      canonical_name: "Procyon",
      object_type: "star",
    },
    designations: {
      cns5: 1895,
      gj: "280.0",
      component: null,
      hip: 37279,
      gaia_dr3: null,
    },
    position: {
      ra: 114.82724201808722,
      dec: 5.227507577481227,
      epoch: 1991.25,
    },
    distance_from_sun: {
      value: 3.5141973874739367,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.015560474930442091,
      },
    },
    photometry: {
      g_mag: null,
      bp_rp: null,
      absolute_g_mag: null,
      g_mag_from_hip: {
        value: 0.2605733290095062,
        uncertainty: {
          kind: "symmetric",
          value: 0.08192764222621918,
        },
      },
      g_rp_from_hip: {
        value: 0.36745157217243574,
        uncertainty: {
          kind: "symmetric",
          value: 0.13115177616399062,
        },
      },
      absolute_g_mag_from_hip: {
        value: 2.5314425712677977,
        uncertainty: {
          kind: "symmetric",
          value: 0.08248992374593335,
        },
      },
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "4633",
    },
    object: {
      id: "57c8ac84-fb2b-41f1-8d4b-75cfba78d4d1",
      canonical_name: "Struve 2398 A",
      object_type: "star",
    },
    designations: {
      cns5: 4633,
      gj: "725",
      component: "A",
      hip: 91768,
      gaia_dr3: "2154880616774131840",
    },
    position: {
      ra: 280.6830708352289,
      dec: 59.638357907754816,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 3.5228624399185406,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.00030956137042330843,
      },
    },
    photometry: {
      g_mag: {
        value: 7.854393,
        uncertainty: {
          kind: "symmetric",
          value: 0.0006184947872571428,
        },
      },
      bp_rp: {
        value: 2.4610574,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 10.119914573691688,
        uncertainty: {
          kind: "symmetric",
          value: 0.0006472595863640515,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "4634",
    },
    object: {
      id: "c05ab167-bc1f-4f04-906d-d4e534628a98",
      canonical_name: "Struve 2398 B",
      object_type: "star",
    },
    designations: {
      cns5: 4634,
      gj: "725",
      component: "B",
      hip: 91772,
      gaia_dr3: "2154880616774131712",
    },
    position: {
      ra: 280.68308624583415,
      dec: 59.635145454818776,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 3.5228743562617537,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.00040228942794576857,
      },
    },
    photometry: {
      g_mag: {
        value: 8.524704,
        uncertainty: {
          kind: "symmetric",
          value: 0.0006870792269032093,
        },
      },
      bp_rp: {
        value: 2.625472,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 10.790218228537803,
        uncertainty: {
          kind: "symmetric",
          value: 0.0007304560446695044,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "90",
    },
    object: {
      id: "1e17e26c-28ed-4a77-9987-bc4d2690ad06",
      canonical_name: "Groombridge 34 B",
      object_type: "star",
    },
    designations: {
      cns5: 90,
      gj: "15",
      component: "B",
      hip: null,
      gaia_dr3: "385334196532776576",
    },
    position: {
      ra: 4.625300681217554,
      dec: 44.02874451664357,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 3.5619573390227997,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.0003961509430369218,
      },
    },
    photometry: {
      g_mag: {
        value: 9.686646,
        uncertainty: {
          kind: "symmetric",
          value: 0.00039600148742064003,
        },
      },
      bp_rp: {
        value: 2.836027,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 11.928202431576032,
        uncertainty: {
          kind: "symmetric",
          value: 0.0004638339019293671,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "89",
    },
    object: {
      id: "982085f6-d84b-40a1-a8df-a8fdfc552da4",
      canonical_name: "Groombridge 34 A",
      object_type: "star",
    },
    designations: {
      cns5: 89,
      gj: "15",
      component: "A",
      hip: 1475,
      gaia_dr3: "385334230892516480",
    },
    position: {
      ra: 4.613226257557736,
      dec: 44.02478674398518,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 3.562000381594909,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.00029277267204562104,
      },
    },
    photometry: {
      g_mag: {
        value: 7.218567,
        uncertainty: {
          kind: "symmetric",
          value: 0.0002538192159511451,
        },
      },
      bp_rp: {
        value: 2.164384,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 9.460097191735361,
        uncertainty: {
          kind: "symmetric",
          value: 0.0003102893816306766,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "2093",
    },
    object: {
      id: "840f1d5c-5ef8-401a-9238-ecd5e13dd7a5",
      canonical_name: "DX Cnc",
      object_type: "star",
    },
    designations: {
      cns5: 2093,
      gj: "1111",
      component: null,
      hip: null,
      gaia_dr3: "703790044252850688",
    },
    position: {
      ra: 127.45009240230564,
      dec: 26.77328596508202,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 3.580897139988553,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.0010258546693007486,
      },
    },
    photometry: {
      g_mag: {
        value: 12.167455,
        uncertainty: {
          kind: "symmetric",
          value: 0.0008664264058493312,
        },
      },
      bp_rp: {
        value: 4.397594,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 14.397495768826218,
        uncertainty: {
          kind: "symmetric",
          value: 0.0010666217381151756,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "5449",
    },
    object: {
      id: "e665d78c-62f4-430d-ac31-3b8d40a79a20",
      canonical_name: "eps Ind A",
      object_type: "star",
    },
    designations: {
      cns5: 5449,
      gj: "845",
      component: "A",
      hip: 108870,
      gaia_dr3: "6412595290592307840",
    },
    position: {
      ra: 330.8724078795965,
      dec: -56.79725466122902,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 3.638438981826665,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.0014514699602027736,
      },
    },
    photometry: {
      g_mag: {
        value: 4.322904,
        uncertainty: {
          kind: "symmetric",
          value: 0.0008032315157520924,
        },
      },
      bp_rp: {
        value: 1.2974196,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 6.518328519925621,
        uncertainty: {
          kind: "symmetric",
          value: 0.0011813483128687804,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "448",
    },
    object: {
      id: "fbdb563f-f968-4775-a309-67dbdb800345",
      canonical_name: "tau Cet",
      object_type: "star",
    },
    designations: {
      cns5: 448,
      gj: "71.0",
      component: null,
      hip: 8102,
      gaia_dr3: "2452378776434477184",
    },
    position: {
      ra: 26.009055057160104,
      dec: -15.933680200693857,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 3.6501680215739545,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.0022650335195725903,
      },
    },
    photometry: {
      g_mag: {
        value: 3.3003998,
        uncertainty: {
          kind: "symmetric",
          value: 0.0010970401369636508,
        },
      },
      bp_rp: {
        value: 1.0512211,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 5.488835519960208,
        uncertainty: {
          kind: "symmetric",
          value: 0.0017375693596938854,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "919",
    },
    object: {
      id: "a17f939b-ae59-4b53-9a12-ef7ea64277bc",
      canonical_name: "GJ 1061",
      object_type: "star",
    },
    designations: {
      cns5: 919,
      gj: "1061",
      component: null,
      hip: null,
      gaia_dr3: "4848140361962951552",
    },
    position: {
      ra: 54.00339387736301,
      dec: -44.51436231604776,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 3.6739190942214823,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.00047719581734449935,
      },
    },
    photometry: {
      g_mag: {
        value: 10.995456,
        uncertainty: {
          kind: "symmetric",
          value: 0.0006639906998872165,
        },
      },
      bp_rp: {
        value: 3.665376,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 13.169808059040612,
        uncertainty: {
          kind: "symmetric",
          value: 0.0007214111951841933,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "5452",
    },
    object: {
      id: "02d508d9-d261-4db1-85c9-04cc98e56154",
      canonical_name: "eps Ind B",
      object_type: "brown_dwarf",
    },
    designations: {
      cns5: 5452,
      gj: "845",
      component: "B",
      hip: null,
      gaia_dr3: "6412596012146801152",
    },
    position: {
      ra: 331.07645259656397,
      dec: -56.79381206688221,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 3.6946991407427134,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.009517392211676556,
      },
    },
    photometry: {
      g_mag: {
        value: 18.056162,
        uncertainty: {
          kind: "symmetric",
          value: 0.005309970086915266,
        },
      },
      bp_rp: {
        value: 5.081965,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 20.218266602090036,
        uncertainty: {
          kind: "symmetric",
          value: 0.007712613183843008,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "334",
    },
    object: {
      id: "73c5bfb9-a7df-4601-9c1e-0ec52562256f",
      canonical_name: "YZ Cet",
      object_type: "star",
    },
    designations: {
      cns5: 334,
      gj: "54.1",
      component: null,
      hip: 5643,
      gaia_dr3: "2358524597030794112",
    },
    position: {
      ra: 18.13325425370941,
      dec: -16.996154872479234,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 3.71594099034074,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.0005186579532646818,
      },
    },
    photometry: {
      g_mag: {
        value: 10.436525,
        uncertainty: {
          kind: "symmetric",
          value: 0.0006180415047746905,
        },
      },
      bp_rp: {
        value: 3.197069,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 12.586180956401776,
        uncertainty: {
          kind: "symmetric",
          value: 0.0006883579807011237,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "1843",
    },
    object: {
      id: "2537bbac-d695-4e3f-873b-59eab2a6c880",
      canonical_name: "Luyten's star",
      object_type: "star",
    },
    designations: {
      cns5: 1843,
      gj: "273",
      component: null,
      hip: 36208,
      gaia_dr3: "3139847906307949696",
    },
    position: {
      ra: 111.85462844259372,
      dec: 5.209382701706996,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 3.7855783499383864,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.0006682912830477167,
      },
    },
    photometry: {
      g_mag: {
        value: 8.576388,
        uncertainty: {
          kind: "symmetric",
          value: 0.0007452162862593055,
        },
      },
      bp_rp: {
        value: 2.7577583,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 10.685726804070491,
        uncertainty: {
          kind: "symmetric",
          value: 0.0008380330518788832,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "723",
    },
    object: {
      id: "cbfda4cb-d7af-49d8-b302-4a90890951d9",
      canonical_name: "Teegarden's Star",
      object_type: "star",
    },
    designations: {
      cns5: 723,
      gj: "10393",
      component: null,
      hip: null,
      gaia_dr3: "35227046884571776",
    },
    position: {
      ra: 43.26964247679057,
      dec: 16.86437381897744,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 3.831453022445309,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.0017437082663343683,
      },
    },
    photometry: {
      g_mag: {
        value: 12.263103,
        uncertainty: {
          kind: "symmetric",
          value: 0.0012613987698693102,
        },
      },
      bp_rp: {
        value: 4.528502,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 14.346285474858348,
        uncertainty: {
          kind: "symmetric",
          value: 0.0016024216322259729,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "1304",
    },
    object: {
      id: "7ea3e04e-2480-4110-8b7a-44d6861b72a2",
      canonical_name: "Kapteyn's Star",
      object_type: "star",
    },
    designations: {
      cns5: 1304,
      gj: "191",
      component: null,
      hip: 24186,
      gaia_dr3: "4810594479418041856",
    },
    position: {
      ra: 77.9599373502188,
      dec: -45.0438126993602,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 3.9338258694281634,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.00029529120630052786,
      },
    },
    photometry: {
      g_mag: {
        value: 8.063552,
        uncertainty: {
          kind: "symmetric",
          value: 0.0003938705648790006,
        },
      },
      bp_rp: {
        value: 2.026646,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 10.089476340055192,
        uncertainty: {
          kind: "symmetric",
          value: 0.000426266674740818,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "5246",
    },
    object: {
      id: "34101855-5521-4845-8e23-50df39cc30ae",
      canonical_name: "Lacaille 8760",
      object_type: "star",
    },
    designations: {
      cns5: 5246,
      gj: "825",
      component: null,
      hip: 105090,
      gaia_dr3: "6583272171336048640",
    },
    position: {
      ra: 319.2950181380955,
      dec: -38.872456400701786,
      epoch: 2016,
    },
    distance_from_sun: {
      value: 3.9696335386096013,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.0006331459231238741,
      },
    },
    photometry: {
      g_mag: {
        value: 5.984104,
        uncertainty: {
          kind: "symmetric",
          value: 0.0003733892771168454,
        },
      },
      bp_rp: {
        value: 1.8535872,
        uncertainty: null,
      },
      absolute_g_mag: {
        value: 7.990351918962276,
        uncertainty: {
          kind: "symmetric",
          value: 0.0005092874864924093,
        },
      },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
  },
  {
    source: {
      catalog: "cns5",
      record: "5550",
    },
    object: {
      id: "d7b3508d-e9df-433b-9eb7-bddb90716409",
      canonical_name: "Kruger 60",
      object_type: "multiple_star",
    },
    designations: {
      cns5: 5550,
      gj: "860",
      component: "AB",
      hip: 110893,
      gaia_dr3: null,
    },
    position: {
      ra: 337.0017403523762,
      dec: 57.69701975998691,
      epoch: 1991.25,
    },
    distance_from_sun: {
      value: 4.000960191374053,
      unit: "pc",
      uncertainty: {
        kind: "symmetric",
        value: 0.029934366187035003,
      },
    },
    photometry: {
      g_mag: null,
      bp_rp: null,
      absolute_g_mag: null,
      g_mag_from_hip: {
        value: 8.325771254047362,
        uncertainty: {
          kind: "symmetric",
          value: 0.0819544866681099,
        },
      },
      g_rp_from_hip: {
        value: 1.2105670701054514,
        uncertainty: {
          kind: "symmetric",
          value: 0.13118532011784165,
        },
      },
      absolute_g_mag_from_hip: {
        value: 10.314950102691729,
        uncertainty: {
          kind: "symmetric",
          value: 0.08354930913891928,
        },
      },
    },
  },
] as unknown as NearRow[];
