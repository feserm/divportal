---
'divportal': minor
---

Explore the BrAPI server: a new menu section, Explore, lists its programs, trials, studies and locations. Each list can be searched by name and filtered by facets with counts (studies by program, trial, location, study type, season and crop), sorted by any column and shared by its address; programs, trials and locations link to their studies. Every signed-in user may browse them (the new permission `brapi.core.read`, held by the role User). The lists read each whole list from the BrAPI server once and share it through the cache; a list with more than 5,000 entries says so, and an administrator can raise the limit in the new settings group "Programs, trials, studies and locations". A busy or unreachable BrAPI server is shown as a message with "Try again". The BrAPI token is now optional, so a public server can be read without one.
