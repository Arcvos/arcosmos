import { Link, createFileRoute } from "@tanstack/react-router";
import { ContentPage, PageHeading, PageSection } from "#/components/layout/ContentPage";
import { LINK } from "#/components/ui/looks";
import { Code, ExternalLink, List } from "#/components/ui/prose";
import { COMPARISON_IMAGE_LICENSE } from "#/lib/share-images";
import { SOURCE_REPO, pageHead, siteUrl } from "#/lib/site";
import { breadcrumbs } from "#/lib/structured-data";

// The terms of service, with what may not be done with Arcosmos (#acceptable-use). A person
// agrees to them by signing in (components/auth/AgreeToTerms.tsx) or by using the API, whose
// OpenAPI document names this page (api/src/v1/index.ts).
//
// Set EFFECTIVE to the day a version is deployed. What the page says of the service is what the
// code does, so change it with:
// - the free plan's limits (db/migrations/0013, RATE_TIERS in api/src/v1/rate-limit.ts), and
//   what counts toward them (api/src/v1/quota.ts);
// - v1's compatibility policy (VERSIONING in api/src/v1/index.ts);
// - a catalog hosted, or a license changed (LICENSING.md, GET /catalogs);
// - deleting an account, connected apps, and students' names, which the privacy policy
//   describes too: the two must agree;
// - billing: before a plan goes on sale, this page needs terms for paying and for refunds.
//
// It leaves out, until the owner settles them: which state's law governs, how disputes are
// settled, a cap on liability, and an address for legal notices.
const EFFECTIVE = "December 30, 2026";

export const Route = createFileRoute("/terms")({
  head: () =>
    pageHead({
      title: "Terms of service | Arcosmos",
      description:
        "The terms for using Arcosmos: API keys and limits, what isn't allowed, the licenses the astronomical data carries, and what we don't promise about its values.",
      canonical: siteUrl("/terms"),
      structuredData: [breadcrumbs([{ name: "Terms of service", url: siteUrl("/terms") }])],
    }),
  component: TermsPage,
});

function TermsPage() {
  return (
    <ContentPage width="text">
      <PageHeading title="Terms of service">
        <p className="text-sm text-muted-foreground">Effective {EFFECTIVE}</p>
        <p>
          In short: use Arcosmos for any lawful purpose, within its limits and without harming it or
          anyone else. The astronomical data belongs to its catalogs, whose licenses you have to
          follow, and Gaia's doesn't allow commercial use without ESA's permission. We take care
          with the data, but don't promise that every value is right.
        </p>
      </PageHeading>

      <PageSection id="agreement" title="Agreeing to these terms">
        <p>
          Arcvos LLC ("we") runs Arcosmos: this website, arcosmos.space, its labs at
          labs.arcosmos.space, and the API and MCP server at api.arcosmos.space. By signing in or
          using the API, you agree to these terms. If you do it for an organization, you agree for
          it, and confirm that you may.
        </p>
        <p>
          Most of the site needs no account. If you use it without one, the parts about what isn't
          allowed, the data's licenses, and what we don't promise still apply to you.
        </p>
        <p>
          The{" "}
          <Link to="/privacy" className={LINK}>
            privacy policy
          </Link>{" "}
          says what we collect and how long we keep it.
        </p>
      </PageSection>

      <PageSection id="account" title="Your account and API keys">
        <List>
          <li>
            <Term>Signing in</Term> is with Google or GitHub, and the first time makes your account.
            Arcosmos isn't meant for children under 13, and they shouldn't make one.
          </li>
          <li>
            <Term>Keep your keys secret.</Term> What's done with a key counts as done by you. Don't
            put one where others can read it, such as a public repository or a web page's code. If
            one gets out, revoke it on your{" "}
            <Link to="/api-keys" className={LINK}>
              API keys page
            </Link>
            , which stops it at once.
          </li>
          <li>
            <Term>Apps you connect,</Term> such as an AI assistant using our{" "}
            <Link to="/docs/guides/mcp" className={LINK}>
              MCP server
            </Link>
            , act for you, and their requests count toward your account's limits. Allow only apps
            you trust. They're run by others, on their own terms, and an assistant can misreport
            what we sent it. You can disconnect one at any time on your API keys page.
          </li>
        </List>
      </PageSection>

      <PageSection id="limits" title="Limits">
        <p>
          On the free plan, an account can make 10,000 API requests each calendar month (UTC) and
          about 10 every 10 seconds, and hold two API keys. All its keys and connected apps share
          those limits. A request that matches a batch of names or positions counts as one for every
          10, and one that we refuse for its rate, or that fails on our side, doesn't count.
        </p>
        <p>
          Past a limit, requests are refused with a 429 that says when to try again. The{" "}
          <Link to="/docs/api" className={LINK}>
            API reference
          </Link>{" "}
          describes these in full. We also limit how many requests one internet address can send
          through the website. We may change any of these limits, and will keep the reference
          current.
        </p>
      </PageSection>

      <PageSection id="acceptable-use" title="What isn't allowed">
        <p>Don't use Arcosmos to break the law, or to help anyone else do so. And don't:</p>
        <List>
          <li>
            <Term>Get around the limits,</Term> such as by opening several accounts, or by sending
            automated requests through the website in place of the API.
          </li>
          <li>
            <Term>Overload or break it:</Term> no traffic meant to slow or stop the service, and no
            attempt to reach accounts, keys or data that aren't yours.
          </li>
          <li>
            <Term>Test its security on other people's data,</Term> or in a way that disrupts the
            service. If you find a weakness, please{" "}
            <Link to="/contact" className={LINK}>
              tell us
            </Link>
            .
          </li>
          <li>
            <Term>Pretend to be someone else,</Term> or to be Arcosmos. You may say truthfully that
            your work uses Arcosmos, but not that we made it or endorse it.
          </li>
          <li>
            <Term>Pass off changed values as a catalog's,</Term> or suggest that ESA, CDS, NASA or
            any other source of the data endorses you.
          </li>
          <li>
            <Term>Send us what doesn't belong here:</Term> malicious code, spam through the contact
            form, or other people's personal information in a lab's answers.
          </li>
        </List>
        <p>
          Search engines and AI crawlers are welcome to read the site, as its{" "}
          <a href="/robots.txt" className={LINK}>
            robots.txt
          </a>{" "}
          allows.
        </p>
      </PageSection>

      <PageSection id="data-licenses" title="The data's own licenses">
        <p>
          We don't own the catalogs, and these terms give you no rights in them beyond what each
          one's publisher gives. An API answer names every catalog it drew on in{" "}
          <Code>metadata.catalogs</Code>, with its citation, and its license where we have one
          recorded. One answer often draws on several, and each part keeps its own license.
          Following them is up to you:
        </p>
        <List>
          <li>
            <Term>Gaia (DR3, DR4 and its exoplanet candidates)</Term> is ESA's, under{" "}
            <ExternalLink href="https://creativecommons.org/licenses/by-nc/3.0/igo/">
              CC BY-NC 3.0 IGO
            </ExternalLink>
            . You must credit it, and you may not use it commercially without ESA's authorization.{" "}
            <ExternalLink href="https://www.cosmos.esa.int/web/esdc/terms-and-conditions">
              ESA's terms
            </ExternalLink>{" "}
            count any use that brings a financial gain, directly or indirectly, and say to ask first
            at data.licences@esa.int. An Arcosmos account or key doesn't include that permission,
            and we can't give it.
          </li>
          <li>
            <Term>Values that come from Gaia by another way.</Term> The nearby-star catalogs CNS5
            and GCNS are built largely on Gaia's measurements, and SIMBAD quotes many of them.
            Values we compute, such as a star's radius or distance, can rest on Gaia's too: each
            names its inputs. If your use is commercial, check these as well.
          </li>
          <li>
            <Term>SIMBAD</Term> is CDS's, under the{" "}
            <ExternalLink href="https://opendatacommons.org/licenses/odbl/1-0/">
              Open Database License (ODbL) 1.0
            </ExternalLink>
            . You must credit it, and if you publish a database adapted from it, you must offer that
            database under the ODbL too.
          </li>
          <li>
            <Term>The NASA Exoplanet Archive, and the catalogs we took from VizieR,</Term> ask to be
            acknowledged or cited. Where an answer gives no license for a catalog, we have none
            recorded. That isn't permission for every use: ask the publisher if yours needs it.
          </li>
          <li>
            <Term>Values we copied from papers</Term> each name their paper. Cite it.
          </li>
          <li>
            <Term>Pictures.</Term> The Milky Way behind the maps and constellations is ESA's, under
            CC BY-SA 3.0 IGO, and the maps on Mercury, Earth, Mars and Jupiter are NASA's.
          </li>
        </List>
        <p>
          The{" "}
          <Link to="/sources" className={LINK}>
            data source pages
          </Link>{" "}
          say how to credit each. This section sums the licenses up to help you find them. It isn't
          legal advice, and the licenses themselves are what counts.
        </p>
      </PageSection>

      <PageSection id="our-work" title="Our code, pictures and name">
        <List>
          <li>
            <Term>The code</Term> is open source: the SDKs under permissive licenses, and the API
            and the website under the AGPL.{" "}
            <ExternalLink href={`${SOURCE_REPO}/blob/master/LICENSING.md`}>
              LICENSING.md
            </ExternalLink>{" "}
            lists them. These terms are for the service we run. They take away nothing those
            licenses give you, and don't cover a copy you run yourself.
          </li>
          <li>
            <Term>The size comparisons' pictures</Term> are free to reuse under{" "}
            <ExternalLink href={COMPARISON_IMAGE_LICENSE.url}>
              {COMPARISON_IMAGE_LICENSE.name}
            </ExternalLink>
            : credit Arcosmos, with a link to the comparison's page. NASA's maps in them stay
            NASA's.
          </li>
          <li>
            <Term>The labs' questions and answer keys</Term> aren't open source. Use them with your
            classes, but please don't republish them, and don't share the keys with students.
          </li>
          <li>
            <Term>The Arcosmos name and logo</Term> come with none of these licenses.
          </li>
        </List>
      </PageSection>

      <PageSection id="classes" title="Labs and classes">
        <p>
          Anyone can do a lab alone, with no account. To assign one to a class or read its answer
          key, a professor needs an account that we've approved as an instructor's. We may ask who
          you are and where you teach, and may withdraw the approval if it's misused.
        </p>
        <p>
          <Term>If you're an instructor:</Term>
        </p>
        <List>
          <li>
            Before you ask a class for names, make sure your school allows it. Some have to approve
            a tool first. We hold those names on your behalf, and what you do with them, and with
            any list you download, is your responsibility.
          </li>
          <li>
            Use students' names and answers only for teaching that class. Delete a student's when
            they ask you to and your school's rules allow it.
          </li>
          <li>
            We don't grade, and nothing checks that a student is who they say. Credit and grades are
            yours to decide, and to keep in your own records.
          </li>
          <li>
            We delete a student's name six months after they start, and a class's results go when
            you delete it or your account. Save what you need before then.
          </li>
        </List>
        <p>
          <Term>If you're a student:</Term> answer as yourself, and leave personal information out
          of written answers, since your professor reads them as you wrote them. The lab's page says
          what your professor will see before you start.
        </p>
        <p>
          What you write in a lab or name a class stays yours. You let us store it and show it to
          the class's professor, and a class's name to its students, to run the lab and for nothing
          else.
        </p>
      </PageSection>

      <PageSection id="no-warranty" title="What we don't promise">
        <p>
          <Term>About the data.</Term> We take care to give each value as its catalog published it,
          with its uncertainty and source. But catalogs contain mistakes and disagree with each
          other, we can match a measurement to the wrong object, and some values are a model's
          estimates or computed by us. Values also change as catalogs are updated. So check what
          matters against the original source before you publish it or rely on it, and don't use
          Arcosmos where a wrong value could hurt someone, such as for navigation. If you find a
          mistake, please{" "}
          <Link to="/contact" className={LINK}>
            tell us
          </Link>
          .
        </p>
        <p>
          <Term>About the service.</Term> Arcosmos may be slow, interrupted or unavailable, and we
          don't promise that it will always be there.
        </p>
        <p>
          So, as far as the law allows, we provide Arcosmos and its data "as is" and "as available",
          with no warranty of any kind, express or implied. That includes any warranty of accuracy,
          merchantability, fitness for a particular purpose, or noninfringement.
        </p>
      </PageSection>

      <PageSection id="liability" title="Liability">
        <p>
          As far as the law allows, Arcvos LLC isn't liable for indirect or consequential losses
          from using Arcosmos or being unable to, or for losses from relying on a value it gave,
          such as lost work, data or profit. Some places don't allow limits like these, and nothing
          here takes away a right that the law says you can't give up.
        </p>
      </PageSection>

      <PageSection id="changes-to-arcosmos" title="Changes to Arcosmos">
        <p>
          We may add, change or remove parts of the site. The API is steadier: within version 1, we
          don't make changes that break a program written against its reference, and it keeps
          answering for at least 12 months after a version 2 is released. The{" "}
          <Link to="/docs/api" hash="overview-versioning" className={LINK}>
            versioning policy
          </Link>{" "}
          says what may change. That policy is about how the API changes, not a promise that it's
          never down.
        </p>
      </PageSection>

      <PageSection id="closing-accounts" title="Closing an account">
        <p>
          <Term>You can close yours at any time,</Term> at the foot of your{" "}
          <Link to="/account" className={LINK}>
            account page
          </Link>
          . Your keys and connected apps stop working at once, and an instructor's classes go with
          their results. It can't be undone. The privacy policy says{" "}
          <Link to="/privacy" hash="your-rights" className={LINK}>
            what's deleted and what lasts longer
          </Link>
          .
        </p>
        <p>
          <Term>We may limit, suspend or close an account,</Term> revoke its keys or block traffic,
          if these terms are broken, if the law requires it, or to protect Arcosmos or the people
          who use it. Where we can, we'll tell you why, and first if it isn't urgent. If you think
          we got it wrong,{" "}
          <Link to="/contact" className={LINK}>
            write to us
          </Link>
          .
        </p>
        <p>
          The parts about the data's licenses, what we don't promise, and liability still apply
          after an account is closed.
        </p>
      </PageSection>

      <PageSection id="payments" title="Payments">
        <p>
          We take no payments through the site yet, so there's nothing here about paying or refunds.
          We'll add that before we do.
        </p>
      </PageSection>

      <PageSection id="changes" title="Changes to these terms">
        <p>
          We'll post any change here and update the date at the top. If a change matters to people
          with accounts, we'll email them before it takes effect. If you go on using your account or
          the API after that, you agree to the new terms. If you don't agree, stop using them, and
          close your account if you have one.
        </p>
      </PageSection>

      <PageSection id="contact" title="Questions">
        <p>
          Ask anything about these terms through the{" "}
          <Link to="/contact" className={LINK}>
            contact page
          </Link>
          .
        </p>
      </PageSection>
    </ContentPage>
  );
}

/** A lead-in to a paragraph or list item, as the privacy policy writes them. */
function Term({ children }: { children: React.ReactNode }) {
  return <strong className="font-semibold text-foreground">{children}</strong>;
}
