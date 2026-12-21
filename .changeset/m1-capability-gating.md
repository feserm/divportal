---
'divportal': minor
---

Capability gating. A module can now declare the BrAPI calls it needs, and it appears only when the BrAPI server offers them. A widget that needs an optional call is hidden on its own while the call is missing. Administrators get a new page, Administration → Modules, which shows every module as on, off or unavailable, with the missing calls or the module it depends on. There they can switch optional modules off and on without a restart. The About page shows each module's state. Nothing changes for current users: no module of this release needs BrAPI calls yet. The BrAPI connection arrives in the next release.
