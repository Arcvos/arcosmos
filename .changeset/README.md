# Changesets

Versions and changelogs for the npm packages under `packages/` (`@arcosmos/*` and `arcosmos`).
The API, the frontend and the monitor are private and never versioned here.

A change to a package adds a changeset saying which packages it bumps and why:

```sh
pnpm changeset
```

The Python SDK (`packages/python-sdk`) isn't an npm package, but it releases at `@arcosmos/sdk`'s
version, so a change to it adds a changeset too, naming `@arcosmos/sdk` and saying what changed
for Python.

A release turns the changesets into versions and changelogs with `pnpm version-packages`, which
runs `changeset version` and then gives the Python SDK the new version. Commit that to master.
The Release workflow (`.github/workflows/release.yml`, run from the Actions tab) then publishes
the npm packages with npm's trusted publishing, and starts the Python SDK's release to PyPI.
AGENTS.md (The npm packages, Releases) has the details.
