---
'divportal': minor
---

The germplasm page: a germplasm found in the search opens on a page of its own, with its names, taxon, synonyms, donors and storage, its permanent identifier (PUI) with a Copy button, and its origin on a map. Below them come its MCPD passport and the studies it was observed in, each linked to its study page; a study page in turn lists the germplasm grown in it. A link of the form `/germplasm/pui?id=<PUI>` opens a germplasm by its PUI, the way collections and analysis results will link to it. Other modules can add sections to the germplasm page. Each part hides when the BrAPI server does not offer the call it needs. The nightly smoke test now also browses the germplasm of the BrAPI test server.
