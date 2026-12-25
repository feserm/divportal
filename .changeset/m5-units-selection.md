---
'divportal': minor
---

Each observation unit has its own page: its position, its levels (rep, block, plot and more), its observations over time, and its germplasm. A germplasm page gains the section "Observations of this germplasm", per study and variable with its course over time, and a variable page carries sections from other modules (the new registry `variable.section`).

Germplasm can now be selected from the trial results, the top and bottom accessions of a variable and the germplasm page, by PUI. The selection is kept in the browser tab, up to 5,000 germplasm; its bar copies the PUIs or downloads them as a CSV file. Collections will take it over in a later release.

The start page offers four new tiles: "Recent studies", "Find germplasm", "Trial results" and "Your selection".

Operators of a BrAPI server that answers no observations to a filter by study (as the BrAPI Community Test Server does) can turn on the setting `quirks.observationsByUnit` of the BrAPI connection; observations are then read through the study's units.
