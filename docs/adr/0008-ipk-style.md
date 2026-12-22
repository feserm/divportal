# ADR-0008: IPK's style guide as the built-in look

- Status: accepted (2026-12-22)
- Date: 2026-12-22
- Milestone: M4
- Amends: CLAUDE.md, module rule 9 ("No hard-coded branding"), for the built-in colours

## Context

DivPortal shipped two neutral themes, `divportallight` (blues) and `divportaldark` (navy and cyan), taken from Scorpion's style guide. An operator could override every colour token in settings (Scorpion's ADR-0051), and CLAUDE.md rule 9 kept branding out of the code.

The maintainer supplied IPK's UI style guide (`docs/style-reference.md`, version 1.0) and asked that DivPortal's styles follow it, app-wide, with IPK's palette as the built-in default rather than as an operator's colour set.

## Decision

### 1. Colours: IPK's palette is the built-in default

- The two built-in themes take the guide's daisyUI tokens (§11): Forest Green `#288000` primary and success, Deep Teal `#006666` secondary and info, Electric Lime `#ccff33` accent, and green-tinted neutrals. In dark mode the primary and success are Fresh Green `#81bd00`. The theme names stay `divportallight` and `divportaldark`, so stored preferences and the `data-theme` values keep working.
- **Three values differ from the guide**, because they fail WCAG 2.1 AA where DivPortal uses them. The guide says to verify actual ratios, and DivPortal's contrast check refuses a colour set that fails:
  - light `warning`: `#986e00` with white text, not `#e6a700` with dark text. `#e6a700` is 2.1:1 as text on white, and DivPortal draws warnings as text (`text-warning`). Dark mode keeps `#e6a700`.
  - dark `secondary` and `info`: `#15847e`, not `#168b85`. White on `#168b85` is 4.2:1, and `#15847e` is the nearest shade of the same hue that reaches 4.5:1.
- Muted text takes the guide's `#617064` (light) and `#a6b6a7` (dark). The glow around the focus ring from the previous guide goes; the guide asks for no unneeded effects.
- **Operators can still override every token** in settings (ADR-0051). Only the default changed. The copies of the built-in values (`BUILT_IN_THEME_COLORS` in contracts, the API reference's palette) follow `app.css`, as their drift tests require.
- **CLAUDE.md rule 9 is amended:** instance name, logos, contact and legal texts still come from settings, and the built-in colours are IPK's (this ADR).

### 2. Geometry, type and components: app-wide

- **Radii and sizes (§8, §11):** `--radius-selector` and `--radius-field` 0.5rem (8 px), `--radius-box` 0.75rem (12 px, cards), `--size-selector` and `--size-field` 0.25rem, `--depth: 1` (a minimal shadow on cards and buttons).
- **Type scale (§5):** page titles (`h1`) are 30 px bold with tight tracking, and section headings (`h2`) 24 px semibold. The classes of 37 titles and 23 section headings changed; daisyUI's `card-title` and smaller headings stay.
- **Navigation (§6):** the active menu item is primary with its content colour (daisyUI's `--menu-active-bg`/`--menu-active-fg`).
- **Tables (§9):** the header on base-200, dividers in base-300, and a 6% primary tint under the hovered row.
- **Interaction (§7):** 180 ms transitions on links, buttons and fields, none with reduced motion. The focus ring was already 2 px with a 2 px offset.
- **Charts and maps (§9):** the series palette starts with Forest Green, Deep Teal and Fresh Green (in dark: Fresh Green, the dark teal, Forest Green) and keeps five distinct hues after them. Lime is a highlight, never a series. The map's circles take the first series colour.

### 3. Not adopted now

- **Inter** (§5): DivPortal keeps the system font stack. Self-hosting Inter would add a runtime dependency and font files on every first visit; it goes to the backlog.
- **The layout of §9** (sidebar, top toolbar, summary metrics): the shell's layout stays. The guide calls it a recommendation, and it is a change of the shell, not of styles.
- **Supplementary variables (§12)** (`--brand-*`, `--app-*`): not added. The daisyUI tokens and Tailwind's scale already carry them, and unused variables would drift.

## Consequences

- DivPortal looks like an IPK application out of the box. Another institute sets its own colours in settings, as before, but starts from IPK's rather than from neutral ones.
- The three darkened values make the guide and the app differ slightly. The header comment of `app.css` and this ADR name them.
- The heading classes are copied Scorpion code in the core modules and the shell. The change is cosmetic and DivPortal-specific, and need not be offered back.
- The chart palette's first neighbours (two greens and a teal) are closer than before for colour-blind readers. Marker shapes and the table of numbers carry the difference, as the guide's "do not rely exclusively on color" asks.
