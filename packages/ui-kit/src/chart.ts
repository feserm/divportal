// The chart adapter (architecture.md: "Apache ECharts behind a chart adapter"). Pages describe a chart as
// data (`ChartSpec`); an adapter draws it. Nothing outside `chart-echarts.ts` knows ECharts, so another
// library can replace it, and a page without a chart never loads it (the adapter is imported when the first
// chart mounts). A chart is not accessible by itself, so every one has a text alternative: the same numbers
// as a table (`tableOf`).
//
// Maps are not charts: `PlaceMap.svelte` draws places on OpenStreetMap with Leaflet (DivPortal ADR-0007).
export type ChartType = 'line' | 'bar' | 'radar' | 'boxplot';

/**
 * One box of a box plot: the whiskers (`low`, `high`), the quartiles and the median, and the values beyond the whiskers, each with an
 * optional label (the unit and germplasm it belongs to). The caller computes them (Tukey's whiskers, a quantile definition of its own).
 */
export interface ChartBox {
  /** How many values the box summarises. */
  n: number;
  low: number;
  q1: number;
  median: number;
  q3: number;
  high: number;
  outliers: readonly { value: number; label?: string }[];
}

export interface ChartSeries {
  name: string;
  /** One value per category; `null` is a gap. */
  values: readonly (number | null)[];
  /** Draw the series against a second y axis on the right (line and bar charts), for a series of another magnitude. */
  secondary?: boolean;
  /**
   * The series' place in the palette (its colour, marker and dash). The colour follows the thing a series stands for, not its position in
   * the chart: a caller that can hide series gives each its slot among all of them, so hiding one never repaints the others. Default: its index.
   */
  slot?: number;
}

export interface ChartSpec {
  type: ChartType;
  /** The categories: the x axis of a line, bar or box plot, the spokes of a radar chart. */
  categories: readonly string[];
  /** The series; a box plot has none (its `boxes` hold the numbers). */
  series: readonly ChartSeries[];
  /** A box plot's boxes, one per category. */
  boxes?: readonly ChartBox[];
  /**
   * Categories drawn with the highlight outline (a bar of every series, a box): what the page points out, such as the bins of the
   * extreme values. The table marks them too, so the highlight is never told by colour alone.
   */
  highlight?: readonly number[];
  /** What a value is measured in, shown in the tooltip and the table (`%`, `services`). */
  unit?: string;
  /** The outer ring of a radar chart. Without it, the largest value, rounded up. */
  max?: number;
}

export interface ChartTheme {
  colorScheme: 'light' | 'dark';
  /** Series colours in their fixed order, as `#rrggbb`/`rgb()` strings the library can parse. */
  palette: readonly string[];
  /** Text, axes and the lines of the grid. */
  text: string;
  grid: string;
  background: string;
  /** The person asked for less motion: draw without animation. */
  reducedMotion: boolean;
  /** The outline of a highlighted bar or box: Electric Lime, IPK's highlight (never a series colour). Default `HIGHLIGHT`. */
  highlight?: string;
}

/** IPK's highlight colour (docs/style-reference.md §9): an outline, never a series. */
export const HIGHLIGHT = '#ccff33';

export interface ChartHandle {
  /** Draws a new spec, or the same one in a new theme. */
  update(spec: ChartSpec, theme: ChartTheme): void;
  resize(): void;
  /** Shows the tooltip of one category (a person reading by keyboard), or hides it with `null`. A library without tooltips may leave it out. */
  showTip?(index: number | null): void;
  /** The chart as a standalone SVG document (for an export); a library that cannot say leaves it out. */
  toSvg?(): string | undefined;
  dispose(): void;
}

/** What a chart reports back to its page. */
export interface ChartEvents {
  /** A category was chosen (a point of a map clicked): its index. */
  select?: (index: number) => void;
}

export interface ChartAdapter {
  mount(
    element: HTMLElement,
    spec: ChartSpec,
    theme: ChartTheme,
    events?: ChartEvents,
  ): Promise<ChartHandle>;
}

/** What is wrong with a spec, in words for a developer; empty when it can be drawn. */
export function chartProblems(spec: ChartSpec): string[] {
  const problems: string[] = [];
  if (spec.categories.length === 0) problems.push('a chart needs at least one category');
  if (spec.type === 'boxplot') {
    if (spec.boxes?.length !== spec.categories.length)
      problems.push(
        `a box plot has ${spec.boxes?.length ?? 0} boxes for ${spec.categories.length} categories`,
      );
    for (const box of spec.boxes ?? []) {
      const numbers = [box.low, box.q1, box.median, box.q3, box.high];
      if (
        [...numbers, ...box.outliers.map((o) => o.value)].some((value) => !Number.isFinite(value))
      )
        problems.push('a box has a value that is not a finite number');
      else if (numbers.some((value, index) => index > 0 && value < numbers[index - 1]!))
        problems.push('a box must have low ≤ q1 ≤ median ≤ q3 ≤ high');
    }
    return problems;
  }
  if (spec.series.length === 0) problems.push('a chart needs at least one series');
  for (const series of spec.series) {
    if (series.values.length !== spec.categories.length) {
      problems.push(
        `series "${series.name}" has ${series.values.length} values for ${spec.categories.length} categories`,
      );
    }
    if (series.values.some((value) => value !== null && !Number.isFinite(value))) {
      problems.push(`series "${series.name}" has a value that is not a finite number`);
    }
  }
  if (spec.type === 'radar' && spec.categories.length < 3) {
    problems.push('a radar chart needs at least three categories');
  }
  return problems;
}

const formatter = (locale?: string) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });

/** The headers of a box plot's table, after the category: n, the whiskers, the quartiles and median, the outliers. */
export interface BoxHeaders {
  n: string;
  low: string;
  q1: string;
  median: string;
  q3: string;
  high: string;
  outliers: string;
  /** Appended to a highlighted category's name, so the table says what the outline shows. */
  highlighted: string;
}

/**
 * The same numbers as text, for the table that stands in for the picture: one row per category. A box plot has a column per number of
 * its boxes (`boxHeaders` names them); a highlighted category says so after its name.
 */
export function tableOf(
  spec: ChartSpec,
  categoryHeader: string,
  locale?: string,
  boxHeaders?: BoxHeaders,
): { headers: string[]; rows: string[][] } {
  const numbers = formatter(locale);
  const format = (value: number) => numbers.format(value);
  const unit = spec.unit ? ` ${spec.unit}` : '';
  const marked = new Set(spec.highlight ?? []);
  const name = (category: string, index: number) =>
    marked.has(index) && boxHeaders ? `${category} (${boxHeaders.highlighted})` : category;
  if (spec.type === 'boxplot') {
    const headers = boxHeaders ?? {
      n: 'n',
      low: 'low',
      q1: 'q1',
      median: 'median',
      q3: 'q3',
      high: 'high',
      outliers: 'outliers',
      highlighted: 'highlighted',
    };
    return {
      headers: [
        categoryHeader,
        headers.n,
        headers.low,
        headers.q1,
        headers.median,
        headers.q3,
        headers.high,
        headers.outliers,
      ],
      rows: spec.categories.map((category, index) => {
        const box = spec.boxes?.[index];
        if (!box) return [name(category, index), '–', '–', '–', '–', '–', '–', '–'];
        return [
          name(category, index),
          String(box.n),
          ...[box.low, box.q1, box.median, box.q3, box.high].map((v) => `${format(v)}${unit}`),
          box.outliers
            .map((o) => `${format(o.value)}${unit}${o.label ? ` (${o.label})` : ''}`)
            .join(', ') || '–',
        ];
      }),
    };
  }
  return {
    headers: [categoryHeader, ...spec.series.map((series) => series.name)],
    rows: spec.categories.map((category, index) => [
      name(category, index),
      ...spec.series.map((series) => {
        const value = series.values[index];
        return value === null || value === undefined ? '–' : `${format(value)}${unit}`;
      }),
    ]),
  };
}

export type TipKey = 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End' | 'Escape';

/**
 * Where reading by keyboard goes next: the arrow keys step through the categories (without wrapping), Home and End jump to the ends, Escape
 * stops (`null`). The first arrow key lands on the first (right) or last (left) category. Any other key changes nothing.
 */
export function nextCategory(current: number | null, key: string, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case 'ArrowRight':
      return current === null ? 0 : Math.min(current + 1, count - 1);
    case 'ArrowLeft':
      return current === null ? count - 1 : Math.max(current - 1, 0);
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    case 'Escape':
      return null;
    default:
      return current;
  }
}

/** One category as a sentence for a live region: `March 2026: Downloads 12, Share 3 %`. */
export function describeCategory(
  table: { headers: string[]; rows: string[][] },
  index: number,
): string {
  const row = table.rows[index];
  if (!row) return '';
  return `${row[0]}: ${row
    .slice(1)
    .map((cell, at) => `${table.headers[at + 1]} ${cell}`)
    .join(', ')}`;
}

/** The outer ring of a radar chart: the given maximum, or the largest value rounded up to a tidy number. */
export function radarMax(spec: ChartSpec): number {
  if (spec.max !== undefined) return spec.max;
  const largest = Math.max(
    0,
    ...spec.series.flatMap((series) => series.values.filter((v): v is number => v !== null)),
  );
  if (largest === 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(largest));
  return Math.ceil(largest / magnitude) * magnitude;
}

/** Turns any CSS colour (`oklch(...)`, `var(--x)` already resolved, `#abc`) into one every library parses. */
function toRgb(color: string, context: CanvasRenderingContext2D | null): string {
  if (!context) return color;
  context.clearRect(0, 0, 1, 1);
  context.fillStyle = '#000';
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
  return a === 255 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${(a! / 255).toFixed(2)})`;
}

/**
 * The series colours, one fixed categorical palette per colour scheme. The first three are the data palette of IPK's style guide
 * (docs/style-reference.md §9, DivPortal ADR-0008): Forest Green, Deep Teal and Fresh Green in light; in dark, Fresh Green first, as the
 * dark theme's primary, then the dark teal and Forest Green. Electric Lime is the guide's highlight and never a series. Past the third,
 * the palette keeps distinct hues (amber, violet, pink, blue, red) from the palette before, so a chart with many series stays legible.
 * The three greens and the teal are close in hue, for colour-blind readers above all, so a series is never told by colour alone: each
 * has its marker shape (`seriesStyle`), and the table has the numbers.
 */
export const SERIES_PALETTE = {
  light: ['#288000', '#006666', '#81bd00', '#eda100', '#6250d6', '#e87ba4', '#2a78d6', '#e34948'],
  dark: ['#81bd00', '#15847e', '#288000', '#c98500', '#9085e9', '#d55181', '#3987e5', '#e66767'],
} as const;

/** The marker shapes, the second cue of a series beside its colour. Each is drawn by the library and by the legend (`Chart.svelte`). */
export const SERIES_MARKERS = ['circle', 'rect', 'triangle', 'diamond'] as const;
export type SeriesMarker = (typeof SERIES_MARKERS)[number];

/** How a series is drawn: its colour, marker and line. */
export interface SeriesStyle {
  color: string;
  marker: SeriesMarker;
  /** `dashed` for a series on the second axis (the legend says so too), `dotted` once the colours have all been used, else `solid`. */
  line: 'solid' | 'dashed' | 'dotted';
}

/**
 * The style of a series from its slot. Past the eighth slot a colour comes back, but with another line (dotted) and, as the markers cycle
 * by four, the pair of colour and line never does within sixteen series.
 */
export function seriesStyle(
  series: ChartSeries,
  index: number,
  palette: readonly string[],
): SeriesStyle {
  const slot = Math.max(0, Math.trunc(series.slot ?? index));
  const size = Math.max(1, palette.length);
  return {
    color: palette[slot % size] ?? '',
    marker: SERIES_MARKERS[slot % SERIES_MARKERS.length]!,
    line: series.secondary === true ? 'dashed' : slot >= size ? 'dotted' : 'solid',
  };
}

/**
 * The colours of the page's theme (DaisyUI variables on `element`), so a chart follows light and dark.
 * Reads the document; call it in the browser.
 */
export function themeFromElement(element: Element): ChartTheme {
  const style = getComputedStyle(element);
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const read = (name: string, fallback: string) =>
    toRgb(style.getPropertyValue(name).trim() || fallback, context);
  const text = read('--color-base-content', '#1f2937');
  const colorScheme = style.colorScheme.includes('dark') ? 'dark' : 'light';
  return {
    colorScheme,
    palette: SERIES_PALETTE[colorScheme],
    text,
    grid: read('--color-base-300', '#d1d5db'),
    background: read('--color-base-100', '#ffffff'),
    reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  };
}

export interface ChartController {
  /** Draws a new spec. Safe to call before the library has loaded: the last call wins. */
  update(spec: ChartSpec, theme: ChartTheme): void;
  resize(): void;
  /** Shows or hides the tooltip of a category (see `ChartHandle.showTip`). */
  showTip(index: number | null): void;
  /** The chart as an SVG document, or `undefined` while the library is loading or when it cannot say. */
  toSvg(): string | undefined;
  /** Stops the chart. A chart that was still loading is disposed as soon as it arrives. */
  destroy(): void;
}

/**
 * Owns the life of one chart: loads the adapter's chart, hands it the latest spec and theme, and cleans up.
 * It exists because the library loads late (a lazy import), and a page can change the spec, the theme or
 * leave before it has.
 */
export function createChartController(
  adapter: ChartAdapter,
  element: HTMLElement,
  initial: { spec: ChartSpec; theme: ChartTheme },
  onError?: (error: unknown) => void,
  events?: ChartEvents,
): ChartController {
  let latest = initial;
  let handle: ChartHandle | undefined;
  let destroyed = false;

  adapter.mount(element, initial.spec, initial.theme, events).then(
    (mounted) => {
      if (destroyed) {
        mounted.dispose();
        return;
      }
      handle = mounted;
      // Whatever changed while the library was loading.
      if (latest !== initial) handle.update(latest.spec, latest.theme);
    },
    (error: unknown) => onError?.(error),
  );

  return {
    update(spec, theme) {
      latest = { spec, theme };
      handle?.update(spec, theme);
    },
    resize: () => handle?.resize(),
    showTip: (index) => handle?.showTip?.(index),
    toSvg: () => handle?.toSvg?.(),
    destroy() {
      destroyed = true;
      handle?.dispose();
      handle = undefined;
    },
  };
}
