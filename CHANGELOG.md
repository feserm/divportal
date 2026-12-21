# divportal

## 0.2.0

### Minor Changes

- 765857b: Capability gating. A module can now declare the BrAPI calls it needs, and it appears only when the BrAPI server offers them. A widget that needs an optional call is hidden on its own while the call is missing. Administrators get a new page, Administration → Modules, which shows every module as on, off or unavailable, with the missing calls or the module it depends on. There they can switch optional modules off and on without a restart. The About page shows each module's state. Nothing changes for current users: no module of this release needs BrAPI calls yet. The BrAPI connection arrives in the next release.

## 0.1.0

### Minor Changes

- 02c6749: First release of the rebuilt DivPortal: the kernel and the core modules (identity with local accounts and OIDC, roles and permissions, settings and secrets, audit log, notifications, files, and the shell with dashboard and administration), taken over from Scorpion. Two profiles are built: `full` and `explore`. The default branding is neutral, and operators set the instance name, logos, contact and legal texts in the settings. BrAPI features arrive in later releases.
