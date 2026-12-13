// An ordinary page of the site, as the hubs (/apps, /sources) and the Classroom's pages are:
// under the fixed header, with the site's glow behind its heading, then sections.

/** A page under the fixed header, with the site's glow behind its heading. */
export function ContentPage({ children }: { children: React.ReactNode }) {
  return (
    <main className="relative isolate pt-(--header-height) pb-24">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 -z-10 h-128 bg-[radial-gradient(60%_70%_at_50%_0%,color-mix(in_oklab,var(--color-nebula)_24%,transparent),transparent_70%)]"
      />
      <div className="gutter mx-auto flex max-w-5xl flex-col gap-12 pt-[clamp(2.5rem,8svh,5rem)]">
        {children}
      </div>
    </main>
  );
}

/** A page's heading: what section it is in (if it says), its title, and a paragraph under it. */
export function PageHeading({
  eyebrow,
  title,
  children,
}: {
  eyebrow?: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <header className="flex max-w-3xl flex-col gap-4">
      {eyebrow && (
        <p className="text-xs font-medium tracking-[0.16em] text-nebula-soft uppercase">
          {eyebrow}
        </p>
      )}
      <h1 className="font-display text-[clamp(1.9rem,4.5vw,3.25rem)] leading-[0.98] font-black text-balance font-stretch-125% uppercase">
        {title}
      </h1>
      <div className="flex flex-col gap-3 text-base leading-relaxed text-muted-foreground">
        {children}
      </div>
    </header>
  );
}

/** A section of a page, under a small heading. */
export function PageSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
        {title}
      </h2>
      {children}
    </section>
  );
}
