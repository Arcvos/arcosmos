# Changesets

Versions and changelogs for the npm packages under `packages/` (`@arcosmos/*` and `arcosmos`).
The API, the frontend and the monitor are private and never versioned here.

A change to a package adds a changeset saying which packages it bumps and why:

```sh
pnpm changeset
```

A release turns the changesets into versions and changelogs (`pnpm changeset version`), committed
to master. The Release workflow (`.github/workflows/release.yml`, run from the Actions tab) then
publishes them with npm's trusted publishing. AGENTS.md (The npm packages, Releases) has the
details.
