---
'@arcosmos/sdk': patch
---

It now depends on `@arcosmos/astronomy` 0.2.0. If your project installs that package too, upgrade
both together: with two copies of it, the client doesn't recognize a `Quantity` made by the other.
