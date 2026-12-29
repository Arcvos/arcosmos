import { Link, createFileRoute } from "@tanstack/react-router";
import { Answer, Example, GuidePage } from "#/components/docs/guides/GuidePage";
import { guideHead } from "#/components/docs/guides/guides";
import { PageSection } from "#/components/layout/ContentPage";
import { Code, List, Note } from "#/components/ui/prose";
import { LINK } from "#/components/ui/looks";

const TO = "/docs/guides/resolve-names";

export const Route = createFileRoute("/docs/guides/resolve-names")({
  head: () => guideHead(TO),
  component: ResolveNames,
});

// The answers below are trimmed from the API's, 2026-12-05.
const ALPHA_ORIONIS = {
  query: "alpha Orionis",
  method: "identifier",
  matched_identifier: "alf Ori",
  namespace: "bayer_flamsteed",
  match: "name_variant",
  confidence: 1,
  matched_by: "simbad_identifier",
  source_catalog: "simbad",
  other_candidates: [],
};

const MU_CEP = {
  query: "mu Cep",
  method: "identifier",
  matched_identifier: "mu. Cep",
  namespace: "bayer_flamsteed",
  match: "name_variant",
  confidence: 1,
  matched_by: "simbad_identifier",
  source_catalog: "simbad",
  other_candidates: [
    {
      id: "51c4c8e1-cb6a-4f83-a31b-9f565f156f94",
      canonical_name: "MU Cep",
      object_type: "star",
      matched_identifier: "MU Cep",
      match: "name",
      confidence: 1,
      citations: 47,
    },
  ],
};

const TYPO = {
  error: {
    code: "not_found",
    message: 'No object is known by "Betelguese".',
    details: {
      suggestions: [
        {
          id: "ef957432-56ce-418c-b315-f03357c83dac",
          canonical_name: "Betelgeuse",
          object_type: "star",
          name: "Betelgeuse",
          similarity: 0.46666667,
          citations: 1804,
        },
      ],
    },
  },
};

const BATCH_ENTRIES = [
  {
    query: "Sirius",
    status: "resolved",
    object: {
      id: "fb8450f2-4c0e-4677-85a2-0f840e7bf3c9",
      canonical_name: "Sirius",
      object_type: "star",
    },
    position: {
      ra: 101.2885410520664,
      dec: -16.713143062644765,
      unit: "deg",
      frame: "ICRS",
      epoch: 1991.25,
      uncertainty: null,
      source: { catalog: "cns5", release: "2026-11-11" },
    },
  },
  {
    query: "Betelguese",
    status: "not_found",
    message: 'No object is known by "Betelguese".',
    suggestions: [
      {
        id: "ef957432-56ce-418c-b315-f03357c83dac",
        canonical_name: "Betelgeuse",
        object_type: "star",
        name: "Betelgeuse",
        similarity: 0.46666667,
        citations: 1804,
      },
    ],
  },
];

function ResolveNames() {
  return (
    <GuidePage
      to={TO}
      lead={
        <p>
          Every route that takes an object takes it by any name it goes by: a proper name, a Bayer
          or Flamsteed designation, a catalog number, a Gaia source id. The API matches the name
          against SIMBAD's 70 million identifiers and its other catalogs', resolves it to one
          object, and says how it matched.
        </p>
      }
    >
      <PageSection id="any-name" title="Any name or designation">
        <Example name="names" caption="Five names, one star: the same object and the same id." />
        <p>
          Names are compared once case, spacing and punctuation are set aside, Greek letters and
          their names are read alike (<Code>α</Code>, <Code>alpha</Code>, <Code>alf</Code>), and so
          are a constellation's genitive and its abbreviation (<Code>Orionis</Code>,{" "}
          <Code>Ori</Code>). <Code>metadata.resolution</Code> says what matched:
        </p>
        <Answer value={ALPHA_ORIONIS} caption="metadata.resolution for alpha Orionis" />
        <List>
          <li>
            <Code>matched_identifier</Code> is the name as the catalog writes it, and{" "}
            <Code>namespace</Code> the kind of name.
          </li>
          <li>
            <Code>match</Code> is <Code>name</Code> for the name as written,{" "}
            <Code>name_variant</Code> for another way of writing it, <Code>alias</Code> for a
            popular name, and <Code>loose</Code> when only its letters and digits matched:
            "Stephenson 218" finds Stephenson 2-18.
          </li>
          <li>
            <Code>other_candidates</Code> lists the other objects the name could mean, ranked below
            the one chosen.
          </li>
        </List>
      </PageSection>

      <PageSection id="ids" title="Store the id, not the name">
        <p>
          Every object has an id, a UUID such as <Code>ef957432-56ce-418c-b315-f03357c83dac</Code>,
          that every route takes in place of a name. Ids are permanent. Names are not: catalogs
          rename objects, and a name added later can make another ambiguous. When two objects turn
          out to be one, the id of the one merged away still answers, with the other, and{" "}
          <Code>resolution.merged_from</Code> says so. So resolve a name once and keep the id.
        </p>
      </PageSection>

      <PageSection id="ambiguous" title="When a name fits several objects">
        <p>
          "tau CMa" is both a star and the cluster around it, NGC 2362, and SIMBAD cites them about
          equally. A name that fits several objects equally well is a 300{" "}
          <Code>ambiguous_identifier</Code>, listing the candidates to choose from by id:
        </p>
        <Example name="ambiguous" />
        <p>
          Where one candidate is far better known, it's chosen: when SIMBAD lists at least ten times
          as many papers for it as for the next, it wins, and <Code>resolution.chosen_by</Code> is{" "}
          <Code>citations</Code>. "M 51" is the Whirlpool Galaxy, with thousands of papers, not the
          variable star SV* M 51, with 6, which stays in <Code>other_candidates</Code>.
        </p>
        <Note>
          Mu and nu are Greek letters unless written in capitals. "mu Cep" and "μ Cep" are the red
          supergiant μ Cephei; "MU Cep", as the variable-star catalog writes its names, is the
          variable star. Each answer lists the other in <Code>other_candidates</Code>.
        </Note>
        <Answer value={MU_CEP} caption="metadata.resolution for mu Cep" />
      </PageSection>

      <PageSection id="typos" title="Misspelled names">
        <p>
          A name nothing matches is a 404 <Code>not_found</Code>, and its{" "}
          <Code>details.suggestions</Code> offer up to five names that look like it, the most alike
          first. A suggestion is never taken for a match: ask the reader, or request it.
        </p>
        <Answer value={TYPO} caption="GET /objects/Betelguese" />
        <p>
          The SDKs raise it as an error with its details typed, as{" "}
          <Link to="/docs/guides/getting-started" hash="errors" className={LINK}>
            Getting started
          </Link>{" "}
          shows.
        </p>
      </PageSection>

      <PageSection id="batch" title="Many names at once">
        <p>
          <Code>POST /objects/resolve</Code> takes up to 100 names and answers each with a status of
          its own: <Code>resolved</Code> (with the object and its position), <Code>ambiguous</Code>{" "}
          (with its candidates), <Code>not_found</Code> (with suggestions) or <Code>invalid</Code>.
          One bad name doesn't fail the list, and the batch costs one request for every 10 names.
        </p>
        <Example name="batch" />
        <Answer value={BATCH_ENTRIES} caption="Two of the five entries, in the order sent" />
      </PageSection>

      <PageSection id="complete" title="Completing names as they're typed">
        <p>
          For a search box, <Code>GET /names</Code> completes a name from two letters or digits,
          each object once by its best name, names that start with what was typed first, then the
          most cited. Each completion's <Code>query</Code> is what to request the object by: its
          name where the name leads back to it, else its id.
        </p>
        <Example name="complete" />
      </PageSection>
    </GuidePage>
  );
}
