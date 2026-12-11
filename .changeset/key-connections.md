---
'@arcosmos/sdk': patch
'arcosmos': patch
---

Types: an API key, and each key in an account's usage, carry `connection`: the app it was
made for when someone connected that app by signing in (as MCP clients can at `/mcp`), or null
for a key created on the keys page. The Python SDK's `ApiKey` and `AccountKeyUsage` gain the
same field.
