---
'divportal': minor
---

The BrAPI server's `/serverinfo` now decides which modules are available. A job reads it every 15 minutes and after a change of the address or the token, keeps the last good answer when the server cannot be reached, and fails closed when the address changes. Operators enter the BrAPI address and token on the new page Administration › BrAPI server, see the calls the server offers, and can check it again at once; the page of modules shows where its states come from.
