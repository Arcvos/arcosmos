---
'@arcosmos/sdk': minor
'arcosmos': minor
---

**Breaking:** `POST /sky/match`'s `moved.uncertainty` (`sky.match()`) is now
`{ kind: 'symmetric', value, unit: 'mas' }`, as the API's other uncertainties give their kind,
not a bare number of milliarcseconds. Read `moved.uncertainty.value` where you read
`moved.uncertainty`. It is still null when SIMBAD lacks either error. Both SDKs' types say so.
