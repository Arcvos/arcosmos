---
"@arcosmos/sdk": patch
---

A planet search's `host_distance` now takes Gaia DR4's parallax into account, so it is the
distance the host's own page gives for every host. The documentation of the parameters and
fields says so, in TypeScript and Python. No type changes.
