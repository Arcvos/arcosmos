import { Link, createFileRoute } from "@tanstack/react-router";
import { ContentPage, PageHeading, PageSection } from "#/components/layout/ContentPage";
import { LINK } from "#/components/ui/looks";
import { Code, ExternalLink, List } from "#/components/ui/prose";
import { pageHead, siteUrl } from "#/lib/site";
import { breadcrumbs } from "#/lib/structured-data";

// The privacy policy, for visitors and for Google's review of the sign-in consent screen,
// which needs a policy on this domain linked from the home page (the footer links it).
//
// Every statement here describes what the code does, so change the page with the code, and
// move EFFECTIVE when the policy changes. Each of these needs a line here:
// - a cookie, or anything kept in the browser;
// - a third party a page loads from (as the fonts come from Google Fonts, in __root.tsx), or
//   one Cloudflare adds to our pages: Web Analytics is turned on in its dashboard, not here;
// - a table or log holding something about a person;
// - another sign-in provider, or more scopes from one;
// - billing.
const EFFECTIVE = "December 30, 2026";
const PRIVACY_EMAIL = "privacy@arcosmos.space";

export const Route = createFileRoute("/privacy")({
  head: () =>
    pageHead({
      title: "Privacy policy | Arcosmos",
      description:
        "What Arcosmos collects, why, and for how long. Most of the site needs no account, signing in shares only your name, email address and picture, and nothing is sold or used for ads.",
      canonical: siteUrl("/privacy"),
      structuredData: [breadcrumbs([{ name: "Privacy policy", url: siteUrl("/privacy") }])],
    }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <ContentPage width="text">
      <PageHeading title="Privacy policy">
        <p className="text-sm text-muted-foreground">Effective {EFFECTIVE}</p>
        <p>
          Arcosmos is run by Arcvos LLC. Most of it needs no account, and used that way we keep
          nothing that says who you are, with one exception: a professor can ask their class for
          names. If you sign in, we keep your name, email address and picture, your API keys, and
          how much they've been used. We count page views without cookies. We don't sell any of it,
          show ads, or follow you to other sites.
        </p>
      </PageHeading>
      <PageSection id="who" title="Who we are">
        <p>
          Arcvos LLC ("we") runs Arcosmos: this website, arcosmos.space, its labs at
          labs.arcosmos.space, and the API at api.arcosmos.space. Arcvos LLC is responsible for the
          personal data this policy describes. Write to <Email /> with any question about it, or to
          use any of the rights below.
        </p>
      </PageSection>

      <PageSection id="without-an-account" title="Using Arcosmos without an account">
        <p>The apps, star lists, labs and documentation need no account. While you use them:</p>
        <List>
          <li>
            <Term>Your IP address</Term> reaches our servers with every request, as with any
            website. We use it to limit how many requests one address can make, and we don't store
            it with what you looked at.
          </li>
          <li>
            <Term>What the site asks our API is recorded:</Term> the address requested (which says
            what was looked up, such as a star's name), the answer's status and how long it took,
            and which app asked. The record names the website as the caller, not you, and holds no
            IP address. It's kept for three months, to find problems and to see which parts of the
            site get used.
          </li>
          <li>
            <Term>Page views are counted</Term> with Cloudflare Web Analytics, to see which pages
            get used and how fast they load. A script on each page reports the page's address
            (without anything after a "?"), the page that linked to it, how long it took to load,
            and your browser and operating system. Cloudflare works out your country and kind of
            device from the request. The report sets no cookie, keeps nothing in your browser, and
            carries no name, email address or account. Cloudflare says it{" "}
            <ExternalLink href="https://developers.cloudflare.com/web-analytics/about/">
              doesn't collect or use visitors' personal data
            </ExternalLink>{" "}
            for this. An ad blocker can stop it, and everything here still works.
          </li>
          <li>
            <Term>Cookies.</Term> We set none for a visitor who isn't signed in. Cloudflare, which
            serves the site, may set a cookie of its own to tell people from bots. We don't track
            anyone across other sites, so a Do Not Track signal has nothing to turn off.
          </li>
          <li>
            <Term>Storage in your browser.</Term> The guides remember which programming language you
            chose for their examples, and a lab keeps your answers, and the name you type for its
            report, in the browser tab until you close it. Where a professor lets their class finish
            a lab later, the browser itself keeps them, with your name if the class asked for it,
            for 30 days after you last worked on it, so closing the tab doesn't lose them. Anyone
            using that browser can open them. The lab's link has a button that removes them. None of
            this is sent to us, except from a lab you opened with a professor's link (see{" "}
            <a href="#labs" className={LINK}>
              Labs assigned to a class
            </a>
            ).
          </li>
          <li>
            <Term>Fonts.</Term> The site's fonts come from Google Fonts, so your browser fetches
            them from Google's servers, which see its IP address as any server does (see{" "}
            <ExternalLink href="https://policies.google.com/privacy">
              Google's privacy policy
            </ExternalLink>
            ).
          </li>
        </List>
      </PageSection>

      <PageSection id="labs" title="Labs assigned to a class">
        <p>
          A professor can assign a lab by sending their class a link (labs.arcosmos.space/a/ and a
          code). Students need no account. When you start a lab from such a link, we keep:
        </p>
        <List>
          <li>
            <Term>Your answers:</Term> for each question, your first answer and your latest, whether
            each was right, how many times you tried, and when you started, answered and finished.
            We don't give grades or keep them.
          </li>
          <li>
            <Term>A random number</Term> that tells your answers from another student's. Your
            browser holds it. We don't keep your IP address or your device with it.
          </li>
          <li>
            <Term>Your name, only if your professor asks for it.</Term> Then you type your first and
            last name to start.
          </li>
        </List>
        <p>
          Page views are counted here as on the rest of the site. A lab's page address can include
          the class link's code, but never an answer or a name.
        </p>
        <p>
          The link's page says what your professor will see before you start. We use the answers,
          and the names, only to show the professor who assigned the lab how it went.
        </p>
        <p>
          <Term>If your class isn't asked for names,</Term> which is how every class begins, your
          professor sees the class's answers together, never whose each one is. The name you type
          for the report stays in your browser. Written answers are shown as you wrote them, so
          leave out anything that says who you are. Since nothing says which answers are yours, we
          can't find them for you later, but your professor can delete them all.
        </p>
        <p>
          <Term>If your professor asks for names,</Term> they see yours with when you started and
          finished and what you answered. We delete your name six months after you start, or sooner
          if your professor stops asking for names. Your answers stay in the class's results without
          it. Your professor can also delete your answers, the assignment or the class, and your
          name with them. They can download a list of who started and finished, when, and how many
          questions each got right, and a copy they've downloaded is theirs to keep or delete.
        </p>
        <p>
          From a professor we keep the name their students see, the school they teach at, their
          classes' names, and what they've assigned and when it's due. Anyone with a student link
          sees the professor's name, the class's name and the due date.
        </p>
      </PageSection>

      <PageSection id="signing-in" title="Signing in">
        <p>
          You need an account only to create API keys, connect an app or assign labs to a class. You
          sign in with Google or GitHub, so we hold no passwords. When you sign in:
        </p>
        <List>
          <li>
            <Term>From Google or GitHub</Term> we receive your name, email address, profile picture,
            and the provider's id for your account. That's all we ask for: no access to your email,
            files, contacts or repositories.
          </li>
          <li>
            The provider also gives us <Term>access tokens</Term>, which could only fetch that same
            profile again. We never use them, and they're stored encrypted.
          </li>
          <li>
            <Term>Each session</Term> stores the IP address and browser it was started from. We use
            them only to look into a security problem with an account.
          </li>
          <li>
            <Term>Two cookies:</Term> the session cookie (
            <Code>__Secure-arcosmos.session_token</Code>), which keeps you signed in until a week
            after you last use the site, and one that lasts five minutes while you sign in, to tie
            the provider's answer to your browser. Signing out ends the session. The labs, at
            labs.arcosmos.space, have a sign-in of their own: signing in there sets the same two
            cookies for that address alone, and signs you in to the same account.
          </li>
          <li>
            <Term>Your account</Term> holds its name (taken from yours) and your API keys: each
            key's name, its first characters, when it was created and revoked, and a one-way hash of
            it. We never keep the key itself.
          </li>
          <li>
            <Term>How you found Arcosmos,</Term> if you tell us. We ask once, when you create your
            first key, and you can skip it. We keep your answer, or that you skipped, with your
            account, and use it only to see what brings people here.
          </li>
          <li>
            <Term>Your API usage:</Term> for each key, how many requests it made each day, by route
            and result, with the day's first and last request, and a monthly total for your plan's
            quota. The request record described above also names your key and account for each
            request made with your key, and is kept three months like the rest. Using the apps while
            signed in is recorded under the website, not your account.
          </li>
        </List>
      </PageSection>

      <PageSection id="connected-apps" title="Connected apps">
        <p>
          An app, such as an AI assistant using our{" "}
          <Link to="/docs/guides/mcp" className={LINK}>
            MCP server
          </Link>
          , can ask to use Arcosmos with your account. You sign in here, and we show you which app
          is asking, what it may do, and where it will send you back, before you choose. If you
          allow it, we keep:
        </p>
        <List>
          <li>
            <Term>The app's registration:</Term> its name, the addresses it sends people back to,
            and what it publishes about itself (its website, logo, terms). The app supplies these,
            not you.
          </li>
          <li>
            <Term>Your consent:</Term> which app, what you allowed, and when.
          </li>
          <li>
            <Term>The connection,</Term> kept as a key of your account named after the app, and
            listed on your API keys page. Its requests are recorded and counted as a key's are.
          </li>
          <li>
            <Term>The app's tokens:</Term> access tokens that last an hour, and refresh tokens that
            last 30 days unless used. We store only hashes of them.
          </li>
        </List>
        <p>
          The app learns only an id for your account: not your name, your email address, your API
          keys, or anything of your Google or GitHub account. Disconnecting it on your API keys page
          stops it at once, and deletes its tokens and your consent.
        </p>
      </PageSection>

      <PageSection id="google-user-data" title="Google user data">
        <p>
          If you sign in with Google, Arcosmos receives your name, email address and profile
          picture, through Google's <Code>openid</Code>, <Code>email</Code> and <Code>profile</Code>{" "}
          scopes, and nothing else from your Google account.
        </p>
        <List>
          <li>
            <Term>How we use it:</Term> to sign you in, to show you who you're signed in as, to name
            your account, and to write to you about your account when we need to.
          </li>
          <li>
            <Term>Sharing:</Term> we don't sell it, share it with or transfer it to anyone, use it
            for advertising, or use it to train AI models. Only the service providers listed below
            handle it, on our behalf and only to run Arcosmos, unless the law requires us to
            disclose it.
          </li>
          <li>
            <Term>Storage and protection:</Term> it's stored in our database in the United States
            and sent only over encrypted connections, and the tokens Google gives us are encrypted
            where they're stored.
          </li>
          <li>
            <Term>Retention and deletion:</Term> it's kept while you have an account, and goes when
            you delete it (see Your rights, below). You can also remove Arcosmos's access from your{" "}
            <ExternalLink href="https://myaccount.google.com/connections">
              Google Account
            </ExternalLink>{" "}
            at any time. That stops you from signing in with Google, but doesn't delete what we
            hold.
          </li>
        </List>
        <p>
          Arcosmos's use and transfer of information received from Google APIs adheres to the{" "}
          <ExternalLink href="https://developers.google.com/terms/api-services-user-data-policy">
            Google API Services User Data Policy
          </ExternalLink>
          , including the Limited Use requirements.
        </p>
      </PageSection>

      <PageSection id="contact-form" title="The contact form">
        <p>
          A message sent from the{" "}
          <Link to="/contact" className={LINK}>
            contact page
          </Link>{" "}
          is emailed to our inbox, with the address you give as the one to reply to. The site keeps
          no copy. We use your address only to answer you, and never send it anything else. Your IP
          address is used, and not stored, to limit how many messages one address can send.
        </p>
      </PageSection>

      <PageSection id="service-providers" title="Who handles data for us">
        <p>These companies process data on our behalf, only to run Arcosmos:</p>
        <List>
          <li>
            <Term>Cloudflare</Term> hosts the website and the API and protects them from abuse. It
            sends the contact form's mail and receives mail sent to us, holds the request record,
            keeps our servers' error logs, and counts page views.
          </li>
          <li>
            <Term>PlanetScale</Term> hosts our database, on Amazon Web Services in the United
            States.
          </li>
          <li>
            <Term>Google and GitHub</Term> sign you in, whichever you choose.
          </li>
          <li>
            <Term>Google Fonts</Term> serves the site's fonts.
          </li>
          <li>
            <Term>Our email provider</Term> holds the mail we receive.
          </li>
        </List>
        <p>
          We use no advertising services, and no analytics service but Cloudflare's. We don't sell
          or rent personal data, and disclose it otherwise only when the law requires us to.
        </p>
      </PageSection>

      <PageSection id="retention" title="How long we keep it">
        <List>
          <li>
            <Term>Your account, keys, usage counts and how you found us:</Term> until your account
            is deleted.
          </li>
          <li>
            <Term>Connected apps:</Term> until you disconnect them or your account is deleted. Their
            tokens expire as described above.
          </li>
          <li>
            <Term>Classes, and what their students answered:</Term> until the professor deletes the
            class or the assignment, or their account is deleted.
          </li>
          <li>
            <Term>Students' names,</Term> in a class that asks for them: six months from when each
            student starts, or until the professor stops asking. Copies in our database's backups
            expire within a few days after that.
          </li>
          <li>
            <Term>Sessions:</Term> signing out deletes a session. One that expires stops working at
            once, and its record is deleted with your account.
          </li>
          <li>
            <Term>The request record:</Term> three months.
          </li>
          <li>
            <Term>Page view counts:</Term> as long as Cloudflare keeps them, which we don't set.
          </li>
          <li>
            <Term>Error logs:</Term> up to a week.
          </li>
          <li>
            <Term>Mail:</Term> as long as the conversation needs it.
          </li>
        </List>
      </PageSection>

      <PageSection id="your-rights" title="Your rights">
        <p>
          You can delete your account yourself, at the foot of your{" "}
          <Link to="/account" className={LINK}>
            account page
          </Link>
          . That deletes at once your name, email address and picture, your keys and connected apps
          (which stop working), sessions, sign-in records, usage counts and how you found us, and a
          professor's classes with their results. Some things last longer:
        </p>
        <List>
          <li>
            the request record, which can't be edited: what it holds about your keys and account is
            gone within three months;
          </li>
          <li>backups of our database, which expire within a few days;</li>
          <li>mail you've sent us, as above.</li>
        </List>
        <p>
          Or write to <Email /> from the address on your account, and within 30 days we'll:
        </p>
        <List>
          <li>tell you what we hold about you, and give you a copy;</li>
          <li>correct anything that's wrong;</li>
          <li>or delete your account for you.</li>
        </List>
        <p>
          A student whose class was asked for names can do the same without an account. Ask your
          professor, who can delete your name and answers at once, or write to us with your name,
          your class and who teaches it. Once your name is deleted, nothing says which answers were
          yours.
        </p>
        <p>
          Depending on where you live, you may have further rights, such as to object to how your
          data is used, or to complain to your data protection authority. Under the EU's and UK's
          GDPR, we rely on providing the service you asked for (your account, keys and classes) and
          on our legitimate interest in keeping Arcosmos secure and working (the request record,
          page view counts, logs and rate limits). We hold students' names on behalf of the professor who asked for
          them.
        </p>
      </PageSection>

      <PageSection id="security" title="Security">
        <p>
          Everything travels over HTTPS. API keys and apps' tokens are stored only as hashes,
          sign-in tokens are encrypted, and the API reaches the database through a role that can
          change only what it needs to. No system is perfectly secure: if a breach affects your
          data, we'll tell you as the law requires.
        </p>
      </PageSection>

      <PageSection id="where" title="Where your data is">
        <p>
          Our database is in the United States, and Cloudflare answers each request from a data
          center near you. Wherever you use Arcosmos from, your data is processed in the United
          States.
        </p>
      </PageSection>

      <PageSection id="children" title="Children">
        <p>
          Arcosmos isn't meant for children under 13, and they shouldn't make an account. Students
          can use the apps and labs without one. A lab sends us a student's name only when their
          professor has asked the class for names.
        </p>
      </PageSection>

      <PageSection id="payments" title="Paid plans">
        <p>
          We take no payments through the site yet. When billing arrives, this page will say which
          payment processor handles it and what it receives.
        </p>
      </PageSection>

      <PageSection id="changes" title="Changes to this policy">
        <p>
          We'll post any change here and update the date at the top. If a change affects how we use
          the data of people with accounts, we'll email them before it takes effect.
        </p>
      </PageSection>
    </ContentPage>
  );
}

/** A lead-in to a paragraph or list item, as the About page writes them. */
function Term({ children }: { children: React.ReactNode }) {
  return <strong className="font-semibold text-foreground">{children}</strong>;
}

function Email() {
  return (
    <a href={`mailto:${PRIVACY_EMAIL}`} className={LINK}>
      {PRIVACY_EMAIL}
    </a>
  );
}
