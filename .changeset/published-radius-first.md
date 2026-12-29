---
'@arcosmos/sdk': patch
'arcosmos': patch
---

Docs: an object's `derived` field says that a radius is no longer computed from an estimated angular
diameter for a star whose radius a paper publishes: read `radius` among its `measurements`. Nor is
one computed from the diameters JMDC gives of Cruzalèbes et al. 2013, whose errors it copied too
small, or from two their own paper doubts (beta Sagittae's and lambda Herculis's). The Python SDK's
types carry the same description.
