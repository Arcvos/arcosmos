---
'@arcosmos/sdk': patch
'arcosmos': patch
---

Docs: an object's `derived` field says that a radius is no longer computed from an estimated angular
diameter for a star whose radius a paper publishes: read `radius` among its `measurements`. Nor is
one computed from the diameters of Cruzalèbes et al. 2013, whose errors JMDC copied too small. The
Python SDK's types carry the same description.
