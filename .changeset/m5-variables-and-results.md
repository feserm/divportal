---
'divportal': minor
---

Phenotyping, part 1: Explore has a new entry, Variables, that lists the observation variables of the BrAPI server with their trait, method and scale, filtered by data type, trait class and crop. Each variable has a page with its scale's categories and its ontology references; only web addresses and DOIs become links. Behind it, a new internal API reads the results of a trial study by study (units or germplasm × variables, one value per unit and variable from its time series, the latest by default). A view that would read more than 50 requests or more than `resultsLimit` observations (a new setting, 200,000 by default) says so and lists each study's size instead of showing part of the results. The results page itself follows in the next release step. Every signed-in user may see them (the new permission `brapi.phenotyping.read`, held by the role User).

For operators: `brapi.client` has a new setting `pageSizes`, the page size per entity type; observations and observation units are read 10,000 per page by default, and a server that sends smaller pages is followed.
