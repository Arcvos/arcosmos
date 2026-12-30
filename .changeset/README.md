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

While changesets wait here, the Release workflow (`.github/workflows/release.yml`) keeps a pull
request open, "Version Packages", with the versions and changelogs they make
(`pnpm version-packages`). Merging it publishes the npm packages, then the Python SDK to PyPI.
AGENTS.md (The npm packages, Releases) has the details.
