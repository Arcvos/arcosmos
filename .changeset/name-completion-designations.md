---
'@arcosmos/sdk': patch
'arcosmos': patch
---

`names.complete()` (`GET /names`) completes the designations that serve as names,
written out as people write them: `UY Scu` offers UY Scuti, `Eta Car` Eta Carinae. When the
whole query names an object as `GET /objects/{identifier}` would resolve it, that object comes
first, and look-alikes aren't offered. A completion's `match` gains the value `resolved`, for
an object that only the whole query names (`HD 206936`). It's typed in both the TypeScript and
the Python SDK.
