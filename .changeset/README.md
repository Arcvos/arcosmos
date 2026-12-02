# Changesets

Versions and changelogs for the npm packages under `packages/` (`@arcosmos/*`). The API, the
frontend and the monitor are private and never versioned here, and so are the packages while
they are marked `"private": true`.

A change to a package adds a changeset saying which packages it bumps and why:

```sh
pnpm changeset
```

A release turns the changesets into versions and changelogs (`pnpm changeset version`), and CI
publishes them with npm's trusted publishing. Nothing is published until this repo is public;
the plan is linked from AGENTS.md (Repo layout).
