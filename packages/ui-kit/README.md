# @divportal/ui-kit

> Copied from Scorpion at `d6ad9e3` and adapted ([DivPortal ADR-0002](../../docs/adr/0002-copy-kernel-and-core-modules.md)). A bare ADR number here means Scorpion's ADR, and milestone or sprint names (M3, M12a, …) are Scorpion's.

Shared Svelte code of the web app and of the pages of modules. The pieces of M5 sprint 3 (`SchemaForm`, `DataTable`, `Wizard`, `Facets`, the chart
adapter, toasts, the confirm dialog, tabs, breadcrumb and pagination) are listed at the end.

**In place (M5 sprint 1):**

- `createTranslator(bundles, locale)`, `mergeBundles()`, `interpolate()`: the message catalogue. Keys are prefixed with the area that owns
  them (`nav.home`); a missing text falls back to English and then to the key.
- **Languages (sprint 2):** `en` and `de` (`SUPPORTED_LOCALES`). `negotiateLocale({ preferred, acceptLanguage, instanceDefault })` picks one in the order of
  ADR-0022: the person's preference `notifications.locale`, the browser's `Accept-Language`, the instance default, English (the web app has no instance
  default to pass yet, see the backlog). A text that depends on a number has one key per plural form of the language, `sessions.count.one` and
  `sessions.count.other`, and `t('sessions.count', { count })` picks the form (`Intl.PluralRules`).
- **Two checks fail the build** (`apps/web/src/catalogue.test.ts`): `catalogueProblems()` for a key one language lacks, other placeholders in a text, or a plural
  form without `other`; and a scan of every `.svelte` file for a text node or a visible attribute (`aria-label`, `title`, `placeholder`, `alt`) that is
  not `{t('key')}`.
- `setShell()` / `getShell()`: what the layout hands to every page through Svelte's context: `href()` (the only way to build a link),
  `t()`, the typed `api`, `session()`, `navigation()` and `branding()`.
- `SafeHtml`: the one component that renders HTML from a string, for text the server has sanitised. ESLint refuses `{@html}` anywhere else.

**Sprint 2 of M5 adds the pieces the sign-in and profile screens share:**

- Forms: `TextField` (a label, a hint and the server's messages tied to the input with `for`, `aria-describedby` and `aria-invalid`; pass `autocomplete` as the browser names
  it, never `off` on a password field), `TextArea`, `SubmitButton` (disabled until the page is interactive, so a browser can never send a form by itself and put a password
  in the address, and while a request runs), `Alert` (`role="alert"` for an error, `status` otherwise), `Time` (a moment in the person's language and zone, the same markup on
  the server and in the browser). `failureOf(error)` reads a thrown `ApiError` as `{ status, type, fields, general, retryAfterSeconds }`; the server judges the input and the
  page shows its words.
- `Dialog`: a modal on the platform's `<dialog>` (focus trap, inert page, Escape; focus goes back to the button that opened it).
- **Re-authentication** ([ADR-0025](https://github.com/scorpion-monitoring/scorpion/blob/d6ad9e377120f57f70c095a88545b19df53e2320/docs/adr/0025-absolute-session-lifetime-and-recent-authentication.md)): `getShell().withReauth(action, intent?)` runs an action; on
  `401 reauthentication-required` the layout's `ReauthDialog` asks for the password (`POST /account/reauthenticate`), and for an account with none (`409`) for a sign-in at a
  provider (`POST /account/reauthenticate/oidc/{provider}`), then runs the action again. The password path keeps the action in memory. The provider path leaves the page and the
  callback returns to the start page with no return path, so the intended path and an `intent` (an id and a small payload, never a secret) are kept in `sessionStorage` for ten
  minutes; after the return the layout (`takeReturn`) opens the path again, and the page that asked finds its intent with `getShell().takeIntent(id)` and repeats the action. The
  path is checked with `localPath()` as a `returnTo` is, and the entry is removed when it is read. The logic is `createReauthController()` (no Svelte, `reauth.test.ts`).
- The shell also hands pages `localPath()`, `refresh()` (ask the server again who is signed in, what they may see and in which language), `goto()` and `replaceUrl()` (which
  drops a `#fragment` once a page has read its token).

## Sprint 3: forms, tables and the rest

Each component has a unit test of its logic (plain functions, no Svelte, table-driven), and a spec of its own in
[`apps/web/e2e/components`](../../apps/web/e2e/components) that checks what it does, that it works with the keyboard alone
(`[component:<Name>] keyboard`) and that axe finds no serious or critical violation in the light theme, both themes where colour is the point (`[component:<Name>] axe`).
The specs run a harness page (`harness/`, built and served by `e2e/support/harness.ts`) with the application's
Content-Security-Policy in a meta tag, so a component that needs an inline style or script fails there.
`pnpm test:e2e` runs them as the project `components`; `E2E_COMPONENTS_ONLY=1 pnpm exec playwright test --project=components` (in `apps/web`) skips the database and the servers.

- **`SchemaForm`** (`schema-form.ts` has the rules): a form from a JSON Schema, the output of `z.toJSONSchema(schema, { io: 'input' })`. It draws strings (with `format`,
  `minLength`, `maxLength`; a long one is a text area; `writeOnly` is a password field), numbers and integers, booleans, enums (a select), arrays of scalars and arrays of objects
  (add, remove and **move up or down with the keyboard**, announced in a live region), nested objects (a fieldset), a choice between shapes (`oneOf`/`anyOf`, a select that shows the
  fields of the chosen one; a pinned `const` is never drawn) and, for anything else, the value as it is, kept and not edited. It repeats no rule of the schema: the server judges.
  It sends what was filled in (an emptied optional field is left out, and so is a secret nobody typed) and puts the messages of a 422 on the field they name.
  - **The convention (M5 plan, decision 6).** A module describes a setting with Zod's `.meta({ title, description, group, order, widget })`; Zod copies those keys into the JSON
    Schema (`.describe(text)` is `description`), and the form reads only those (`x-group`, `x-order` and `x-widget` are accepted too). `title` is the label (the key in words
    when there is none), `description` the hint, `group` the fieldset a field belongs to (loose fields first, then the groups in the order they are first used), `order` moves a field
    within its object (declaration order otherwise), `widget` names a custom control: the page passes `widgets={{ logo: LogoUpload }}` (a component that takes `WidgetProps`); a name the page does not pass is looked up among the field widgets that modules contribute through `wizardExtensions.widgets` (M16 sprint 3, ADR-0057: the indicator picker of `bibliometrics` on the generic settings page), and an unknown name draws the field as its type says. A widget may draw a whole object: it gets the server's messages at its own field as `errors` and those of the fields inside it as `errorsBelow`, by relative pointer (`/light`). `errorPrefix` may have several segments (`values.branding`).
    Nothing else in a schema changes the form.
  - **A secret is `writeOnly`**: a password field that is empty even when a value is stored (nothing is stored in a setting, see "Secrets" in the core.settings README), with
    `autocomplete="new-password"`, and sent only when something was typed.
  - **Messages of a failure.** Pass `failure={failureOf(error)}` and, when the API puts a prefix in front of the path (`values` for the body of a settings save), `errorPrefix`. The API
    names a field with dotted segments (`sessions.absoluteDays`, `providers.1.id`); JSON pointers are understood too. Every message is also in a list at the top (focused after a failed
    save) with the name of its field and its parents (`Providers › Item 2 › Id`). A `409` is shown by passing `conflict` and `onreload`.
- **`DataTable`**: the list envelope of the API (pages from 0). Columns are `{ key, header, sortable?, value?, cell?, rowHeader? }` (`cell` is a snippet); the actions of a row go in the
  `actions` snippet. With `onsort` the server sorts (and the page keeps its own `sort`); without it the table sorts the rows it was given, stable by the row key, the empty value last.
  Loading, error (with a retry) and empty are states of its own. A real `<table>` with a caption, `scope`s and `aria-sort`; Up and Down move between the buttons and links of two rows.
- **`Pagination`** (inside `DataTable`, and alone): page buttons with a window and gaps, the range as a polite live region, an optional page size.
- **`Wizard`** (`wizard.ts`): steps, a check per step (`validate`), back and forward, a progress list that goes back to a step already reached, focus on the new step's heading, and a
  leave-page guard while the page says it is `dirty` (`getShell().guardLeave`; the layout asks on a link and on a reload). It keeps no state: the page does.
- **`Facets`** (`facets.ts`): checkbox and range filters whose selection lives in the address (`?f.status=active&f.year.min=2010`), so a filtered list can be bookmarked. The page reads
  the address with `parseFacets()`; the component writes it back with `href(path)` and `goto()` and drops `page`. A value from an address is checked (length, characters, limits).
- **`Chart`** (`chart.ts`, `chart-echarts.ts`): a chart described as data (`ChartSpec`: `line`, `bar`, `radar` or `boxplot`, categories, series, a unit) and drawn by an adapter. A box plot (DivPortal ADR-0009) takes one `ChartBox` per category (n, whiskers, quartiles, median, labelled outliers drawn as points); `highlight` outlines categories (bars or boxes) in Electric Lime (`HIGHLIGHT`), and the table names them. ECharts is behind
  the adapter and **loaded when the first chart mounts**, so a page without a chart never fetches it; the SVG renderer needs no inline style. The colours follow the theme (DaisyUI
  variables, light, dark and a change of either) and the size of the box. The text alternative is part of the component: the picture is one labelled image, and a button shows the
  same numbers as a table. A spec that cannot be drawn says so and keeps the table. `createChartController()` owns the late load and is tested with a stub adapter.
- **`PlaceMap`** (`place-map.ts`, DivPortal ADR-0007): places (a name, a longitude, a latitude) as circles on OpenStreetMap's tiles, drawn by **Leaflet, loaded when the first map mounts**.
  Names are tooltips as text nodes, never HTML. The tiles send only the instance's origin as Referer (`strict-origin`), and the CSP's `img-src` allows `https://tile.openstreetmap.org`.
  A button shows the places as a table, where a place that can be chosen (`onselect`) is a button. Each map says that it loads tiles from OSM.
- **`Toasts`** and `getShell().toaster` (`toaster.ts`): `toaster.success(text)`, `.info(text)`, `.error(text)`. A success or an information goes after a few seconds; an error stays until it is closed.
- **`ConfirmDialog`**: a `Dialog` with a message and two buttons, opening on the safe one (Cancel first in the page order). **`Tabs`** (arrows, Home and End, one Tab into the panel),
  **`Breadcrumb`** (the last item is the page).
- `zod` is set to `jitless` by `@divportal/contracts/client`, because the page's policy has no `unsafe-eval` and zod would otherwise try `new Function` on first use.
- **New runtime dependency: `echarts`** (the one named in CLAUDE.md), behind the adapter.
- **New runtime dependency: `leaflet`** (DivPortal ADR-0007), for `PlaceMap` only.

## `FacetSearch` (M12a sprint 3)

The faceted search of a list (in Scorpion: its service catalogues; in DivPortal: the germplasm and study searches to come). **One state, several looks**: `FacetSearch.svelte` holds the text, the
selection, the address, the history and the announcements; a look (`facet-search/*Look.svelte`, picked by name in `facet-search/looks.ts`)
only draws and calls the functions of the `view` it is given (`facet-search/types.ts`). The pure parts are in `facet-search/model.ts` with
table-driven tests.

- **Props:** `definitions` (the facets as `Facets` takes them, counted over the text and the other facets), `suggestions` (the same
  counted without the text, for the hint below; default `definitions`), `state` and `q` (from the address), `total`, `look`, `path`,
  `label`, `countKey` (the page's words for the count line: `<key>.one`, `.other`, `.none`, `.noName`), `shortcuts`, and the list itself
  as children. A page passes the look it wants, for example from a module setting.
- **The address** is the one `Facets` wrote (`?q=&f.<facet>=<value>`, `f.<facet>.min`/`.max`), built by `facetSearchParams()` over
  `serializeFacets()`: every change drops `page`; `sort`, `dir` and `pageSize` stay.
- **Live search:** the text is sent after 250 ms of rest (Enter sends at once). A run of typing adds **one** history entry and
  replaces it while it goes on; a filter change replaces the entry, as before. The shell's `goto(…, { keep: true })` keeps the focus in
  the box and the scroll where it is.
- **The count line** above the list ("12 services match", "1 service", "No services match" with "Clear all") and a polite live region
  that says the same after every answer (not on the first render), with "Stage: Production removed." before it when a chip was removed.
  When the text matches no name but a facet value (decision Q2), the line says "No services match the name" and offers the best value
  ("Filter by Provider: IPK Gatersleben (12)"), which adds it and clears the text; `q` keeps its meaning.
- **Looks:** `sidebar` (the search box above, `Facets` beside the list from `lg`; the look of the catalogues before the sprint) and `bar`
  (a row of facet disclosure buttons under the box whose value panel opens as a popover, a bottom sheet below `sm`; Escape closes it and
  gives the focus back to its button; one chip per facet named with every value, "Clear all"; after a removal the focus goes to the next
  chip, the one before, or the box).
- **`combined`** (the default look of a new instance): one ARIA 1.2 combobox above the list. The chips of the chosen facets sit before the
  input in the same box (out of the tab order: Tab into the box reaches the input, Shift+Tab reaches the chips; a chip opens its facet, its ×
  removes it); ✕ clears the text and the filters. Focusing the empty box opens a listbox of the facets **with no active option** (so a screen
  reader says the combobox, its name and "expanded" first); ↓ ↑ move, Enter or → opens a facet's value panel (second level, with a back
  entry), typing narrows its values, Space chooses (the panel stays open; while a filter is typed, Space types until an arrow key was
  pressed), Escape or ← (empty filter) goes back, Escape on the facets closes the list with the focus in the box, Backspace in the empty
  box removes the last chip and announces it, Tab leaves. A range panel takes the focus into its fields and gives it back on Escape.
  Typed text searches the names; the list then offers the facet values whose label matches (group "Matching values", with counts, from
  `suggestions`) above the facets, and shows only when it has something to offer or is asked for (↓, a click), so it never hides the rows
  the name found. `provider:ipk`, `Anbieter:ipk`, `provider:"IPK Gat"` narrow the list to that facet and are **not** sent as a search
  (Escape puts back the search they stood in for); an unknown facet name is plain text. The list is drawn in the flow under the box (it
  pushes the results down, never covers them); a press outside closes it after its click. Below `sm` the chips fold after the first into
  a `+N` chip, so the box keeps to two lines. `shortcuts` (the public page) adds a row of facet buttons that open the list at a facet.
- **Value panels** (`bar` and `combined`): one per facet type, picked through `PANELS` in `facet-search/panels.ts` (a new facet type adds a panel there,
  no `if` in a look). The list panel is a multi-select listbox with counts; above 8 values a filter field narrows it (the label in the
  page's language, without case or accents), at most 50 values are drawn and "N more, type to narrow" says how many are not. The range
  panel has from and to within the facet's limits; Enter applies, and from > to is refused with a message, never sent.
- **Tests:** `facet-search/model.test.ts` (the parser of `facet:value`, the address, offers, chips, ranges) and
  `apps/web/e2e/components/facet-search.spec.ts` over the scene `facet-search` (`?look=&set=2x3|6|300|range|zero`): keyboard, focus, the
  live region and axe in both themes.

## `DashboardGrid` (M11 sprint 2)

The widget grid of the start page, on [Snapgrid](https://snapgrid.dev/svelte/docs/getting-started)'s **headless API** (`createGridContainer`, `createGridItem` with
`attachHandle`, `createGridResizeHandle`, `createContainerWidth`, under dnd-kit's `DragDropProvider`), **in `src/dashboard-grid/` and nowhere else**: nothing outside that
directory imports Snapgrid or dnd-kit (ESLint `no-restricted-imports` and `dashboard-grid/boundary.test.ts` say so), so a replacement is that directory
([ADR-0042](https://github.com/scorpion-monitoring/scorpion/blob/d6ad9e377120f57f70c095a88545b19df53e2320/docs/adr/0042-dashboard-document-and-grid.md), Decision 2, "Amended in sprint 2").

- **Loading.** The component is not in the main entry. `loadDashboardGrid()` (typed by `DashboardGridComponent`) imports it, so Snapgrid and dnd-kit are fetched by the page that draws the
  grid and by no other. The pure rules are exported normally (`moveTile`, `resizeTile`, `placeNew`, `stackedOrder`, `visibleLayout`, `newInstanceId`, ... in `src/dashboard-grid/layout.ts`).
- **Props.** `tiles: GridTile[]` (`{ id, x, y, w, h, minW?, maxW?, minH?, maxH? }`; the page owns them), `editing`, `label(id)` (the name for people and screen readers),
  `tile` (a snippet that draws a tile's body), `onchange(tiles, { kind: 'move' | 'resize' | 'remove', id })`, and optionally `hasSettings(id)`, `ondrawn(count)` (how many tiles draw something now) and `settings` (a snippet: the shell of a
  widget's settings dialog, with a gear on the tile). The instance exposes `focusTile(id)`, `announce(text)` and `openSettings(id)` (M13c: opens a tile's settings dialog from outside the edit bar, such as a widget's own gear in view mode). The dialog stays mounted, so closing it by Escape or by the form's Apply or Cancel gives focus back to whatever opened it.
- **The five wrappers the prototype proved necessary** (each has a test in `e2e/components/dashboard-grid.spec.ts`): the **move grip** is a real `<button aria-label="Move …">` that carries
  `attachHandle` (dnd-kit then puts its role, tab stop and keyboard sensor on the grip and not on the tile, which would be `nested-interactive`; in view mode a hidden handle takes
  them); the **resize handle** is ours, 24 px, `aria-hidden`, `tabindex="-1"`, `role="presentation"` set before attachment (Snapgrid has no keyboard resize, so the buttons are the only
  keyboard path); the grid is **remounted when the mode changes** (`{#key}`), which clears the stale `aria-disabled` dnd-kit leaves; under **`prefers-reduced-motion`** the tile has
  `transition: none` and the element's `animate` is taken off, so Snapgrid moves it instantly (zero running animations after a move, one otherwise); **below `md` Snapgrid is not
  rendered**: a stacked list in reading order (`y`, then `x`), no drag, no handles.
- **Buttons.** Every tile has a move grip and buttons for left, right, up, down, wider, narrower, taller, shorter and remove, each named with the widget (`Move Trends right`),
  announced in a polite live region and clamped to the grid and the widget's limits. A tile in the way is passed (up and down swap places; left and right jump to the next free
  place of the row, and refuse when there is none). Focus stays on the pressed button; after a removal it goes to the tile that takes the place; after a remount it goes back to
  the tile that had it.
- **Words.** dnd-kit's own announcements are English; its accessibility plugin is given the page's words (`Provider.svelte` builds the manager with the plugin already configured, because the
  plugin reads its options once): "Picked up …", "Moving … was cancelled", and the instructions. A drop is announced by the grid with the new row and column.
- **Tiles that draw nothing.** The grid watches each tile's body (no element child = nothing to draw): in view mode such a tile has no height and the tiles below rise (tiles never move sideways); in edit mode it stays, with a note. A
  widget that is still loading should leave an element in its place (the web app's `Widget` host does), so it does not count as empty.
- **Style and the CSP.** The component has no `<style>` block (SvelteKit adds the CSS of every dynamic import to the page), only utility classes. dnd-kit's injected `<style>` gets the page's nonce.
- `Icon` is the closed icon table (`@divportal/contracts/icons`) as a component for shared parts and module pages.
- **New runtime dependencies** (ADR-0042, Decision 4): `@snapgridjs/svelte` 0.12.0, `@dnd-kit/svelte` and `@dnd-kit/dom` 0.5.1, pinned exactly (19 packages new to the lockfile, all MIT, none with an install script). `fast-check` is a development dependency (the layout properties).

## The widgets of the dashboard (Scorpion M11 sprint 4, [ADR-0044](https://github.com/scorpion-monitoring/scorpion/blob/d6ad9e377120f57f70c095a88545b19df53e2320/docs/adr/0044-widgets-settings-and-the-read-store.md))

- **`WidgetSettings`** (+ `SettingsFields`, `widget-settings.ts`): the settings form every widget shares, drawn from the JSON Schema of the widget's configuration: `range` (the schema's values), any boolean
  (a checkbox) and any other string enum (a select). A field of another shape (the lists a chart keeps for itself) is not drawn and is kept as it was. "Apply" checks the draft with `checkJsonSchema` and gives
  the new configuration to the widget. `json-schema-check` understands `anyOf` (how Zod writes a nullable value). (Scorpion's service and category pickers, its read store and its "Dashboard defaults" dialog
  served its domain widgets and were removed with them, DivPortal ADR-0002.)
- **`Chart`** gained (additively) `ChartSeries.secondary` (a second y axis on the right, `chartOption` tests), a tooltip drawn **inside the SVG** (`renderMode: 'richText'`; the HTML tooltip needs `style`
  attributes the page's policy refuses) in the colours of the theme, `size="fill"` (the height of the box it is in), reading by keyboard (the arrow keys, Home, End and Escape step through the categories, the tooltip
  follows and a live region says the values: `nextCategory`, `describeCategory`) and a focusable table region when the table is wider than its box.

## The selection (DivPortal M5, [ADR-0009](../../docs/adr/0009-brapi-phenotyping.md), section 7)

- **`createSelection({ storage, key, max })`**: germplasm keyed by PUI, with the DbId beside it (a germplasm without a PUI is kept by its DbId and marked). `add`, `remove`, `toggle`, `has`, `clear`, `size`, `items` and a `max` (default `SELECTION_MAX`, 5,000; adding beyond it is refused and counted). A Svelte store (`subscribe`). Each item carries its `source`: where it was selected (trial, studies, variable, aggregation, rank, and a label for people). The storage is `sessionStorage` in the browser; a stored value that does not parse is dropped.
- **`sharedSelection(basePath)`**: the tab's one selection for the instance at `basePath` (`href('/')`), under the key `divportal.selection:<basePath>`.
- **`DataTable`'s `select`** (`RowSelection<Row>`): a checkbox per row (Space toggles it; Up and Down move between them), one in the heading for the rows shown, and "Select all N matching" below when the caller can fetch them. The table keeps no selection itself.
- **`SelectionBar`**: the count, the list with "remove", "clear", "Copy PUIs" (those without one are left out, and the status says how many) and "Download CSV" (`selectionCsv`: PUI, DbId, name and source; `csvCell` prefixes `'` to a cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return, so a spreadsheet never runs it). Hidden while the selection is empty; `actions` takes more buttons (M7's "Add to collection").
- Component spec: `apps/web/e2e/components/selection.spec.ts` (keyboard, reload, the maximum, the CSV, axe in both themes).

## `saveBlob` (M13c)

`saveBlob(blob, name)` hands the person a file the page made (a click on a link to a blob URL, freed at once). The Export menu of a widget and the
dashboard's "Export dashboard" use it. Browser only.
