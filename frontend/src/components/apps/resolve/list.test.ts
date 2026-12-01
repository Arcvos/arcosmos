import { describe, expect, it } from "vite-plus/test";
import { chunk, COLUMNS, flatten, parseList, toCsv, toJson, toTsv } from "./list";
import type { AmbiguousEntry, ResolvedEntry, Row } from "./types";

const PROXIMA_ID = "0b5e6c1e-4f7a-4d2b-9a43-6f1e2d8c9b10";

const resolved: ResolvedEntry = {
  query: "Proxima Cen",
  status: "resolved",
  object: { id: PROXIMA_ID, canonical_name: "Proxima Centauri", object_type: "star" },
  position: {
    ra: 217.39232147200883,
    dec: -62.67607511676666,
    unit: "deg",
    frame: "ICRS",
    epoch: 2000,
    uncertainty: {
      kind: "error_ellipse",
      major: 0.0234,
      minor: 0.0198,
      angle_deg: 90,
      unit: "mas",
    },
    reference: { bibcode: "2020yCat.1350....0G" },
    source: { catalog: "simbad", release: "2026-10-14" },
  },
  resolution: {
    query: "Proxima Cen",
    method: "identifier",
    matched_identifier: "Proxima Cen",
    namespace: "name",
    match: "name_variant",
    confidence: 1,
    matched_by: "simbad_identifier",
    source_catalog: "simbad",
    other_candidates: [],
  },
};

const ambiguous: AmbiguousEntry = {
  query: "Fomalhaut b",
  status: "ambiguous",
  message: '"Fomalhaut b" names 2 objects equally well. Request one by its id.',
  candidates: [
    {
      id: "11111111-1111-4111-8111-111111111111",
      canonical_name: "Fomalhaut B",
      object_type: "star",
      matched_identifier: "Fomalhaut B",
      match: "name",
      confidence: 1,
      citations: 323,
    },
    {
      id: "22222222-2222-4222-8222-222222222222",
      canonical_name: "Fomalhaut b",
      object_type: "planet",
      matched_identifier: "Fomalhaut b",
      match: "name",
      confidence: 1,
      citations: 210,
    },
  ],
};

describe("parseList", () => {
  it("keeps non-blank lines, trimmed, with their line numbers", () => {
    expect(parseList("  Vega \n\nSirius\r\n\t\nM 31\r")).toEqual([
      { line: 1, query: "Vega" },
      { line: 3, query: "Sirius" },
      { line: 5, query: "M 31" },
    ]);
  });

  it("keeps a tab inside a line, for the API to report", () => {
    expect(parseList("Vega\t0.03")).toEqual([{ line: 1, query: "Vega\t0.03" }]);
  });
});

describe("chunk", () => {
  it("splits into groups of at most the size, in order", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 100)).toEqual([]);
  });
});

describe("flatten", () => {
  it("writes a resolved line's position and match as published", () => {
    const cells = flatten({ line: 4, query: "Proxima Cen", entry: resolved });
    expect(cells).toMatchObject({
      line: 4,
      status: "resolved",
      object_id: PROXIMA_ID,
      ra_deg: 217.39232147200883,
      dec_deg: -62.67607511676666,
      epoch: 2000,
      position_error_major: 0.0234,
      position_error_unit: "mas",
      position_catalog: "simbad",
      position_reference: "2020yCat.1350....0G",
      match: "name_variant",
      matched_in: "simbad",
    });
  });

  it("lists an ambiguous line's candidates, and a chosen one's origin", () => {
    expect(flatten({ line: 1, query: "Fomalhaut b", entry: ambiguous }).note).toBe(
      "2 candidates: Fomalhaut B (11111111-1111-4111-8111-111111111111); " +
        "Fomalhaut b (22222222-2222-4222-8222-222222222222)",
    );
    const chosen: Row = {
      line: 1,
      query: "Fomalhaut b",
      entry: resolved,
      chosen: { from: ambiguous, candidate: ambiguous.candidates[1] },
    };
    expect(flatten(chosen)).toMatchObject({
      status: "resolved",
      match: "chosen",
      matched_identifier: "Fomalhaut b",
      note: "Chosen from 2 candidates",
    });
  });

  it("notes the names suggested for a line nothing matched", () => {
    const row: Row = {
      line: 4,
      query: "Betelguese",
      entry: {
        query: "Betelguese",
        status: "not_found",
        message: 'No object is known by "Betelguese".',
        suggestions: [
          {
            id: "33333333-3333-4333-8333-333333333333",
            canonical_name: "Betelgeuse",
            object_type: "star",
            name: "Betelgeuse",
            similarity: 0.47,
            citations: 1804,
          },
        ],
      },
    };
    expect(flatten(row).note).toBe(
      'No object is known by "Betelguese". Did you mean: Betelgeuse (33333333-3333-4333-8333-333333333333)',
    );
  });

  it("files a line whose batch failed as an error, with the reason", () => {
    const row: Row = {
      line: 2,
      query: "Vega",
      entry: null,
      error: { code: "rate_limited", message: "Too many requests." },
    };
    expect(flatten(row)).toMatchObject({ status: "error", note: "Too many requests." });
  });
});

describe("toCsv", () => {
  const rows: Row[] = [
    { line: 1, query: "Proxima Cen", entry: resolved },
    {
      line: 2,
      query: '=HYPERLINK("x")',
      entry: { query: "x", status: "not_found", message: 'No object is known by "x".' },
    },
  ];
  const [header, first, second] = toCsv(rows).split("\r\n");

  it("has a header naming every column", () => {
    expect(header).toBe(COLUMNS.join(","));
  });

  it("writes numbers in full and quotes text that needs it", () => {
    expect(first).toContain(",217.39232147200883,-62.67607511676666,");
    expect(second.split(",").at(-1)).toBe('"No object is known by ""x""."');
  });

  it("keeps text a spreadsheet would run as a formula from running", () => {
    expect(second).toContain(`,"'=HYPERLINK(""x"")",`);
  });
});

describe("toTsv", () => {
  it("writes one tab-separated line per row, with tabs in text replaced", () => {
    const tsv = toTsv([
      {
        line: 1,
        query: "Vega\t0.03",
        entry: { query: "Vega\t0.03", status: "invalid", message: "Bad." },
      },
    ]);
    const [, line] = tsv.split("\n");
    expect(line.split("\t")).toHaveLength(COLUMNS.length);
    expect(line.split("\t")[1]).toBe("Vega 0.03");
  });
});

describe("toJson", () => {
  it("keeps the API's entries, the line numbers, the choice and the catalogs", () => {
    const rows: Row[] = [
      {
        line: 3,
        query: "Fomalhaut b",
        entry: { ...resolved, query: ambiguous.candidates[1].id },
        chosen: { from: ambiguous, candidate: ambiguous.candidates[1] },
      },
    ];
    const json = JSON.parse(toJson(rows, [], "2026-11-17T00:00:00.000Z"));
    expect(json.endpoint).toBe("POST /api/v1/objects/resolve");
    expect(json.results[0]).toMatchObject({ line: 3, query: "Fomalhaut b", status: "resolved" });
    expect(json.results[0].chosen_from).toHaveLength(2);
    expect(json.results[0].position.ra).toBe(217.39232147200883);
  });
});
