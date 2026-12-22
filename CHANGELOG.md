# divportal

## 0.4.0

### Minor Changes

- 8828630: Explore the BrAPI server: a new menu section, Explore, lists its programs, trials, studies and locations. Each list can be searched by name and filtered by facets with counts (studies by program, trial, location, study type, season and crop), sorted by any column and shared by its address; programs, trials and locations link to their studies. Every signed-in user may browse them (the new permission `brapi.core.read`, held by the role User). The lists read each whole list from the BrAPI server once and share it through the cache; a list with more than 5,000 entries says so, and an administrator can raise the limit in the new settings group "Programs, trials, studies and locations". A busy or unreachable BrAPI server is shown as a message with "Try again". The BrAPI token is now optional, so a public server can be read without one.
- 6864796: The study page: a study's name in the list of studies now opens its page, with its trial, program, location, dates, seasons and contacts as the BrAPI server gives them, the variables observed and the number of observation units per level. Its trial, program and location link to their studies. Later modules add their own sections to this page. The list of locations shows a map of every location that matches the filters, drawn on a world outline that ships with DivPortal, so no map data is loaded from a third party; choosing a place opens its studies, and locations without coordinates are counted under the map. Each part hides when the BrAPI server does not offer the call it needs.

## 0.3.0

### Minor Changes

- 2f21678: BrAPI client, first part. DivPortal now has one way to read a BrAPI 2.1 server, which every BrAPI feature will use. It reads in pages, prefers a server's search and falls back to filtered lists, keeps answers in a cache for a while, and shares one request budget between all its processes so the server's rate limit is respected, waiting when the server asks it to. Administrators find a new settings group, "BrAPI client", for the server's address, page size, request limits and cache lifetimes. The token is stored as the secret `brapi.client.token` and is never shown again. A server on a private or internal address must be named by the deployment in the new environment variable `BRAPI_PRIVATE_HOSTS`. Nothing reads from the server yet: the check of what the server offers, and the BrAPI page for administrators, follow in the next part.
- 90c0ee1: The BrAPI server's `/serverinfo` now decides which modules are available. A job reads it every 15 minutes and after a change of the address or the token, keeps the last good answer when the server cannot be reached, and fails closed when the address changes. Operators enter the BrAPI address and token on the new page Administration › BrAPI server, see the calls the server offers, and can check it again at once; the page of modules shows where its states come from.

## 0.2.0

### Minor Changes

- 765857b: Capability gating. A module can now declare the BrAPI calls it needs, and it appears only when the BrAPI server offers them. A widget that needs an optional call is hidden on its own while the call is missing. Administrators get a new page, Administration → Modules, which shows every module as on, off or unavailable, with the missing calls or the module it depends on. There they can switch optional modules off and on without a restart. The About page shows each module's state. Nothing changes for current users: no module of this release needs BrAPI calls yet. The BrAPI connection arrives in the next release.

## 0.1.0

### Minor Changes

- 02c6749: First release of the rebuilt DivPortal: the kernel and the core modules (identity with local accounts and OIDC, roles and permissions, settings and secrets, audit log, notifications, files, and the shell with dashboard and administration), taken over from Scorpion. Two profiles are built: `full` and `explore`. The default branding is neutral, and operators set the instance name, logos, contact and legal texts in the settings. BrAPI features arrive in later releases.
