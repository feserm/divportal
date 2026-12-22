---
'divportal': minor
---

The germplasm page: a germplasm found in the search opens on a page of its own, with its names, taxon, synonyms, donors and storage, its permanent identifier (PUI) with a Copy button, and its origin on a map. Below them come its MCPD passport and the studies it was observed in, each linked to its study page; a study page in turn lists the germplasm grown in it. A link of the form `/germplasm/pui?id=<PUI>` opens a germplasm by its PUI, the way collections and analysis results will link to it. Other modules can add sections to the germplasm page. Each part hides when the BrAPI server does not offer the call it needs. The nightly smoke test now also browses the germplasm of the BrAPI test server.

Maps are now real OpenStreetMap maps, drawn with Leaflet: the locations map, a germplasm's origin and its collecting site show roads, towns and terrain and zoom down to street level. Each map view loads tiles from OpenStreetMap's servers, which receive the visitor's IP address and the instance's address (never the page). Operators: name OpenStreetMap as a recipient in your privacy notice (its "Legal texts" on the branding settings page, `/admin/settings/branding`).
