---
'@arcosmos/sdk': patch
'arcosmos': patch
---

An exoplanet candidate's `gaia_source` gains `dr3_matched_by`: how its `dr3_designation` was
found, by ESA's cross-match (`dr3_neighbourhood`) or by the same source id confirmed by
position and brightness (`same_source_id_and_position`). That second way is new. It links
the hosts ESA's cross-match leaves out, many of them with an orbital solution, to their DR3
sources. In `GET /objects`, the same link joins a Gaia DR4 source to the stored object of its
DR3 counterpart. The field is typed in both the TypeScript and the Python SDK.
