---
'divportal': minor
---

BrAPI client, first part. DivPortal now has one way to read a BrAPI 2.1 server, which every BrAPI feature will use. It reads in pages, prefers a server's search and falls back to filtered lists, keeps answers in a cache for a while, and shares one request budget between all its processes so the server's rate limit is respected, waiting when the server asks it to. Administrators find a new settings group, "BrAPI client", for the server's address, page size, request limits and cache lifetimes. The token is stored as the secret `brapi.client.token` and is never shown again. A server on a private or internal address must be named by the deployment in the new environment variable `BRAPI_PRIVATE_HOSTS`. Nothing reads from the server yet: the check of what the server offers, and the BrAPI page for administrators, follow in the next part.
