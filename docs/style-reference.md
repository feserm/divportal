# IPK — UI Style Guide

**Version:** 1.0  
**Framework:** daisyUI 5 / Tailwind CSS 4  
**Application:** Web Application / Dashboard  
**Theme modes:** Light and Dark

---

# 1. Design Philosophy

A modern, clean and professional interface design system built around four distinctive colors.

## Design Principles

- Clarity over decoration.
- Purposeful use of color.
- Strong visual hierarchy.
- Consistent component styling.
- Accessible contrast and interaction states.
- Neutral surfaces with distinctive brand accents.

The visual identity should communicate professionalism, freshness, stability and confidence.

---

# 2. Core Color Palette

| Name          | Hex     | Role       | Meaning                            |
| ------------- | ------- | ---------- | ---------------------------------- |
| Forest Green  | #288000 | Primary    | Authority, stability, growth       |
| Fresh Green   | #81bd00 | Secondary  | Energy, progress, freshness        |
| Electric Lime | #ccff33 | Accent     | Attention, interaction, highlights |
| Deep Teal     | #006666 | Structural | Depth, trust, sophistication       |

## Color Usage Hierarchy

Suggested distribution:

| Color category   | Proportion |
| ---------------- | ---------: |
| Neutral surfaces |        50% |
| Primary green    |        20% |
| Deep teal        |        15% |
| Secondary green  |        10% |
| Lime accents     |         5% |

These proportions are directional rather than strict.

## Color Guidelines

### Forest Green — #288000

Primary brand color.

Use for:

- Primary buttons.
- Active navigation.
- Important actions.
- Selected states.
- Positive indicators.
- Brand identity elements.

### Fresh Green — #81bd00

Supporting interaction color.

Use for:

- Secondary actions.
- Progress indicators.
- Data visualizations.
- Interactive highlights.
- Dark-mode primary actions.

### Electric Lime — #ccff33

Accent and attention color.

Use for:

- Special highlights.
- Selected indicators.
- Small decorative elements.
- Important data points.
- Special calls to action.

Avoid using lime for extensive backgrounds or long text passages.

### Deep Teal — #006666

Structural and complementary color.

Use for:

- Secondary buttons.
- Navigation elements.
- Information indicators.
- Secondary data series.
- Visual depth and contrast.

---

# 3. Neutral Color Palette

Neutral colors provide the foundation for both theme modes.

## Light Mode

| Token    | Hex     | Usage                      |
| -------- | ------- | -------------------------- |
| Base 100 | #ffffff | Cards and primary surfaces |
| Base 200 | #f4f7f2 | Page backgrounds           |
| Base 300 | #e5ebe2 | Borders and separators     |
| Content  | #18251b | Primary text               |
| Muted    | #617064 | Secondary text             |

## Dark Mode

| Token    | Hex     | Usage                         |
| -------- | ------- | ----------------------------- |
| Base 100 | #17211b | Primary surfaces              |
| Base 200 | #111a15 | Page backgrounds              |
| Base 300 | #29362c | Borders and elevated surfaces |
| Content  | #edf5ed | Primary text                  |
| Muted    | #a6b6a7 | Secondary text                |

Both neutral palettes intentionally contain subtle green undertones.

---

# 4. Semantic Colors

Semantic colors communicate meaning independently of the brand palette.

| Role        | Color | Hex     |
| ----------- | ----- | ------- |
| Success     | Green | #288000 |
| Information | Teal  | #006666 |
| Warning     | Amber | #e6a700 |
| Error       | Red   | #c43d3d |

## Light Semantic Backgrounds

| Role        | Background |
| ----------- | ---------- |
| Success     | #eaf5e5    |
| Information | #e3f2f0    |
| Warning     | #fff5d9    |
| Error       | #fcebea    |

Use darker tinted surfaces and appropriately contrasting foreground colors in dark mode.

---

# 5. Typography

## Recommended Typeface

**Inter**

Inter is the preferred typeface because of its neutral appearance, readability and suitability for data-heavy applications.

Alternatives:

- Roboto
- Plus Jakarta Sans

## Typography Scale

| Element |    Size |  Weight |
| ------- | ------: | ------: |
| Display | 36–40px |     700 |
| H1      |    30px |     700 |
| H2      |    24px |     600 |
| H3      |    20px |     600 |
| H4      |    16px |     600 |
| Body    | 14–16px |     400 |
| Small   | 12–13px |     400 |
| Labels  | 12–14px | 500–600 |

## Typography Guidelines

- Body line height: 1.5.
- Heading line height: 1.2.
- Large heading letter spacing: -0.02em.
- Use tabular numerals for dashboard data.
- Avoid excessively light font weights.
- Prioritize readability over decorative typography.

---

# 6. Component Styling

## Buttons

| Variant   | Color               | Usage                   |
| --------- | ------------------- | ----------------------- |
| Primary   | Forest Green        | Main actions            |
| Secondary | Deep Teal           | Alternative actions     |
| Accent    | Electric Lime       | Special emphasis        |
| Outline   | Forest Green border | Secondary actions       |
| Ghost     | Transparent         | Toolbar actions         |
| Neutral   | Neutral             | General-purpose actions |

### Button Guidelines

- Primary buttons should be visually dominant.
- Secondary buttons should not compete with primary actions.
- Lime buttons should use dark foreground text.
- Hover and active states should be visually distinguishable.
- Maintain consistent button sizing.

## Cards

| Property      | Recommendation     |
| ------------- | ------------------ |
| Background    | Base 100           |
| Border        | Base 300           |
| Border radius | 12px               |
| Padding       | 16–24px            |
| Shadow        | Minimal            |
| Header        | Semibold           |
| Content       | Base content color |

Use colored surfaces only when emphasis is necessary.

## Navigation

- Background: Base 100 or Base 200.
- Active item: Primary.
- Active text: White.
- Inactive text: Muted.
- Hover: Light green-tinted background.
- Icons: Inherit associated text color.

## Forms and Inputs

- Background: Base 100.
- Border: Base 300.
- Text: Base content.
- Placeholder: Muted.
- Focus border: Primary.
- Focus ring: Translucent green.
- Disabled state: Reduced contrast.

## Badges and Status Indicators

| State       | Presentation |
| ----------- | ------------ |
| Active      | Green        |
| Completed   | Green        |
| Pending     | Amber        |
| Information | Teal         |
| Inactive    | Neutral      |
| Error       | Red          |

Always combine color indicators with readable labels or icons.

---

# 7. Interaction States

| State    | Visual Treatment                 |
| -------- | -------------------------------- |
| Default  | Standard brand color             |
| Hover    | Slight color adjustment          |
| Active   | Stronger color treatment         |
| Focus    | Visible contrasting focus ring   |
| Disabled | Reduced contrast                 |
| Selected | Primary-tinted background        |
| Loading  | Spinner and disabled interaction |

## Interaction Guidelines

- Transition duration: 150–200ms.
- Focus ring: 2px.
- Focus offset: 2px.
- Disabled opacity: Approximately 50–60%.
- Avoid color-only focus indication.
- Respect reduced-motion preferences.

---

# 8. Spacing and Geometry

## Spacing Scale

Use a 4px base spacing system.

| Token | Value |
| ----- | ----: |
| 1     |   4px |
| 2     |   8px |
| 3     |  12px |
| 4     |  16px |
| 6     |  24px |
| 8     |  32px |
| 12    |  48px |
| 16    |  64px |

## Border Radius

| Element          |  Radius |
| ---------------- | ------: |
| Small controls   |     6px |
| Buttons          |     8px |
| Inputs           |     8px |
| Cards            |    12px |
| Modals           |    16px |
| Large containers | 16–20px |
| Pills            |   999px |

## Shadows

Use shadows sparingly.

- Standard cards: No shadow or subtle shadow.
- Dropdowns: Soft shadow.
- Modals: Moderate shadow.
- Floating navigation: Subtle shadow.

Prefer borders for defining layout boundaries.

---

# 9. Dashboard Design Patterns

## Recommended Layout

1. Navigation sidebar.
2. Top application toolbar.
3. Page title and contextual actions.
4. Summary metrics.
5. Main content and visualizations.
6. Supporting tables and secondary information.

## Data Visualization Palette

| Priority         | Color         | Hex     |
| ---------------- | ------------- | ------- |
| Primary series   | Forest Green  | #288000 |
| Secondary series | Deep Teal     | #006666 |
| Third series     | Fresh Green   | #81bd00 |
| Highlight        | Electric Lime | #ccff33 |
| Muted            | Gray Green    | #8b9b8c |

### Chart Guidelines

- Use consistent color assignment across charts.
- Avoid using lime for large data series.
- Use lime to highlight specific values.
- Maintain sufficient contrast.
- Do not rely exclusively on color to distinguish data.

## Tables

- Header: Base 200.
- Body: Base 100.
- Alternating rows: Optional subtle neutral tint.
- Hover: Light green tint.
- Selected row: Primary-tinted background.
- Dividers: Base 300.
- Numeric values: Right aligned.

---

# 10. Accessibility

Target WCAG AA compliance.

| Element                             | Minimum Contrast |
| ----------------------------------- | ---------------: |
| Normal text                         |            4.5:1 |
| Large text                          |              3:1 |
| UI boundaries and graphical objects |    Generally 3:1 |

## Recommended Color Combinations

| Foreground | Background |
| ---------- | ---------- |
| White      | #288000    |
| White      | #006666    |
| #18251b    | #ccff33    |
| #18251b    | #81bd00    |
| #288000    | #ffffff    |
| #006666    | #ffffff    |

Avoid white text on #81bd00.

Always verify actual contrast ratios, including hover, disabled and translucent states.

Never rely on color alone to communicate information.

---

# 11. daisyUI Theme Implementation

The following themes use daisyUI 5 and Tailwind CSS 4 CSS-first configuration.

## Light Theme

```css
@plugin "daisyui/theme" {
  name: 'IPK-light';
  default: true;
  prefersdark: false;
  color-scheme: light;

  /* Foundation */
  --color-base-100: #ffffff;
  --color-base-200: #f4f7f2;
  --color-base-300: #e5ebe2;
  --color-base-content: #18251b;

  /* Brand */
  --color-primary: #288000;
  --color-primary-content: #ffffff;

  --color-secondary: #006666;
  --color-secondary-content: #ffffff;

  --color-accent: #ccff33;
  --color-accent-content: #18251b;

  /* Neutral */
  --color-neutral: #29362c;
  --color-neutral-content: #edf5ed;

  /* Semantic */
  --color-info: #006666;
  --color-info-content: #ffffff;

  --color-success: #288000;
  --color-success-content: #ffffff;

  --color-warning: #e6a700;
  --color-warning-content: #18251b;

  --color-error: #c43d3d;
  --color-error-content: #ffffff;

  /* Geometry */
  --radius-selector: 0.5rem;
  --radius-field: 0.5rem;
  --radius-box: 0.75rem;

  /* Component sizing */
  --size-selector: 0.25rem;
  --size-field: 0.25rem;

  /* Borders and effects */
  --border: 1px;
  --depth: 1;
  --noise: 0;
}
```

## Dark Theme

```css
@plugin "daisyui/theme" {
  name: 'IPK-dark';
  prefersdark: true;
  color-scheme: dark;

  /* Foundation */
  --color-base-100: #17211b;
  --color-base-200: #111a15;
  --color-base-300: #29362c;
  --color-base-content: #edf5ed;

  /* Brand */
  --color-primary: #81bd00;
  --color-primary-content: #18251b;

  --color-secondary: #168b85;
  --color-secondary-content: #ffffff;

  --color-accent: #ccff33;
  --color-accent-content: #18251b;

  /* Neutral */
  --color-neutral: #29362c;
  --color-neutral-content: #edf5ed;

  /* Semantic */
  --color-info: #168b85;
  --color-info-content: #ffffff;

  --color-success: #81bd00;
  --color-success-content: #18251b;

  --color-warning: #e6a700;
  --color-warning-content: #18251b;

  --color-error: #e46b66;
  --color-error-content: #18251b;

  /* Geometry */
  --radius-selector: 0.5rem;
  --radius-field: 0.5rem;
  --radius-box: 0.75rem;

  /* Component sizing */
  --size-selector: 0.25rem;
  --size-field: 0.25rem;

  /* Borders and effects */
  --border: 1px;
  --depth: 1;
  --noise: 0;
}
```

## Theme Activation

Light mode:

```html
<html data-theme="IPK-light"></html>
```

Dark mode:

```html
<html data-theme="IPK-dark"></html>
```

Dynamic theme selection:

```js
document.documentElement.setAttribute('data-theme', 'IPK-dark');
```

Theme selection can be controlled through a user preference or the operating system's color scheme.

---

# 12. Supplementary CSS Variables

These variables provide additional consistency for dashboard-specific components.

```css
:root {
  /* Brand palette */
  --brand-forest: #288000;
  --brand-green: #81bd00;
  --brand-lime: #ccff33;
  --brand-teal: #006666;

  /* Layout */
  --app-sidebar-width: 260px;
  --app-header-height: 64px;
  --app-content-max-width: 1600px;

  /* Geometry */
  --app-radius-sm: 6px;
  --app-radius-md: 8px;
  --app-radius-lg: 12px;
  --app-radius-xl: 16px;

  /* Interaction */
  --app-transition: 180ms ease-in-out;

  /* Charts */
  --chart-primary: #288000;
  --chart-secondary: #006666;
  --chart-tertiary: #81bd00;
  --chart-highlight: #ccff33;
  --chart-muted: #8b9b8c;
}
```

---

# 13. Design Do's and Don'ts

## Do

- Use neutral surfaces with purposeful green accents.
- Maintain consistent spacing and typography.
- Use teal for structural depth.
- Use lime for selective emphasis.
- Keep both themes visually intentional.
- Prioritize accessibility.
- Maintain consistent component styling.

## Don't

- Overload interfaces with saturated colors.
- Use lime for long passages of text.
- Introduce unnecessary gradients.
- Rely on color alone for status indicators.
- Mix arbitrary border radii.
- Use heavy shadows unnecessarily.
- Apply identical color treatments to every component.

---

# 14. Design System Summary

| Category      | Standard                  |
| ------------- | ------------------------- |
| Primary       | #288000                   |
| Secondary     | #81bd00                   |
| Accent        | #ccff33                   |
| Structural    | #006666                   |
| Typography    | Inter                     |
| Spacing       | 4px base                  |
| Border radius | 6–16px                    |
| Light theme   | White / green neutrals    |
| Dark theme    | Charcoal / green neutrals |
| Framework     | daisyUI 5                 |
| CSS framework | Tailwind CSS 4            |

## Final Design Philosophy

Let neutral surfaces do most of the work.

Use forest green and deep teal to establish identity, fresh green to support interactions, and electric lime as a deliberate highlight.

The result should be a modern, clean, professional and recognizable interface that remains consistent across light and dark modes.

---
