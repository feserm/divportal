import { describe, expect, it } from 'vitest';
import {
  chartProblems,
  createChartController,
  mapBounds,
  tableOf,
  type ChartAdapter,
  type ChartHandle,
  type ChartSpec,
  type ChartTheme,
} from './chart.ts';
import { chartOption, WORLD_MAP } from './chart-echarts.ts';

const spec: ChartSpec = {
  type: 'line',
  categories: ['2022', '2023', '2024'],
  series: [
    { name: 'Services', values: [4, 8, null] },
    { name: 'Users', values: [10.456, 20, 30] },
  ],
  unit: 'items',
};
const theme: ChartTheme = {
  colorScheme: 'dark',
  palette: ['#111', '#222'],
  text: '#eee',
  grid: '#333',
  background: '#000',
  reducedMotion: false,
};

describe('chartProblems', () => {
  it('accepts a well-formed spec', () => {
    expect(chartProblems(spec)).toEqual([]);
  });

  it.each<[string, ChartSpec, string]>([
    [
      'no category',
      { ...spec, categories: [], series: [{ name: 'a', values: [] }] },
      'at least one category',
    ],
    ['no series', { ...spec, series: [] }, 'at least one series'],
    [
      'a short series',
      { ...spec, series: [{ name: 'Short', values: [1] }] },
      'series "Short" has 1 values for 3',
    ],
    [
      'infinity',
      { ...spec, series: [{ name: 'Inf', values: [1, Infinity, 3] }] },
      'not a finite number',
    ],
    [
      'a flat radar',
      { type: 'radar', categories: ['a', 'b'], series: [{ name: 's', values: [1, 2] }] },
      'three categories',
    ],
  ])('names the problem of %s', (_name, bad, expected) => {
    expect(chartProblems(bad).join(' ')).toContain(expected);
  });
});

describe('tableOf', () => {
  it('has one row per category and one column per series, with the unit and a dash for a gap', () => {
    expect(tableOf(spec, 'Year', 'en')).toEqual({
      headers: ['Year', 'Services', 'Users'],
      rows: [
        ['2022', '4 items', '10.46 items'],
        ['2023', '8 items', '20 items'],
        ['2024', '–', '30 items'],
      ],
    });
  });
});

interface Option {
  xAxis: { data: string[] };
  yAxis: Record<string, unknown> | Record<string, unknown>[];
  grid: { right: number };
  tooltip: { backgroundColor: string; borderColor: string; textStyle: { color: string } };
  series: {
    type: string;
    name?: string;
    data: unknown[];
    yAxisIndex?: number;
    color?: string;
    symbol?: string;
    lineStyle?: { type: string };
  }[];
  color: string[];
  legend?: unknown;
  animation: boolean;
  radar: { indicator: { name: string; max: number }[] };
}
const optionOf = (chart: ChartSpec, chartTheme: ChartTheme) =>
  chartOption(chart, chartTheme) as unknown as Option;

describe('chartOption', () => {
  it('draws a line chart with the categories on the x axis and the theme colours', () => {
    const option = optionOf(spec, theme);
    expect(option.xAxis.data).toEqual(['2022', '2023', '2024']);
    expect(option.series.map((s) => [s.type, s.name])).toEqual([
      ['line', 'Services'],
      ['line', 'Users'],
    ]);
    expect(option.color).toEqual(['#111', '#222']);
    expect(option.series.map((s) => [s.color, s.symbol, s.lineStyle?.type])).toEqual([
      ['#111', 'circle', 'solid'],
      ['#222', 'rect', 'solid'],
    ]);
    // The legend is HTML beside the chart (it wraps instead of drawing over the axis).
    expect(option.legend).toBeUndefined();
    expect(option.animation).toBe(true);
  });

  it('draws a second y axis on the right for the series that ask for it, and only those use it', () => {
    const option = optionOf(
      { ...spec, series: [spec.series[0]!, { ...spec.series[1]!, secondary: true }] },
      theme,
    );
    const axes = option.yAxis as Record<string, unknown>[];
    expect(axes).toHaveLength(2);
    expect(axes[1]).toMatchObject({ position: 'right', splitLine: { show: false } });
    expect(axes[0]).toMatchObject({ splitLine: { show: true, lineStyle: { color: '#333' } } });
    expect(option.series.map((s) => s.yAxisIndex)).toEqual([0, 1]);
    expect(option.grid.right).toBe(48);
  });

  it('draws a bar chart, shows no legend for one series and stops animation for reduced motion', () => {
    const option = optionOf(
      { ...spec, type: 'bar', series: [spec.series[0]!] },
      { ...theme, reducedMotion: true },
    );
    expect(option.series[0]!.type).toBe('bar');
    expect(option.legend).toBeUndefined();
    expect(option.animation).toBe(false);
  });
});

/** An adapter that records what it was asked, and lets the test decide when the library "arrives". */
function stubAdapter() {
  const calls: string[] = [];
  let release!: () => void;
  const loaded = new Promise<void>((resolve) => (release = resolve));
  const handle: ChartHandle = {
    update: (next, nextTheme) =>
      calls.push(`update ${next.series[0]!.name} ${nextTheme.colorScheme}`),
    resize: () => calls.push('resize'),
    dispose: () => calls.push('dispose'),
  };
  const adapter: ChartAdapter = {
    mount: async (_element, first, firstTheme) => {
      calls.push(`mount ${first.series[0]!.name} ${firstTheme.colorScheme}`);
      await loaded;
      return handle;
    },
  };
  return { adapter, calls, release };
}

describe('createChartController', () => {
  const element = {} as HTMLElement;
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('gives the library the newest spec when it arrives late, and only that', async () => {
    const { adapter, calls, release } = stubAdapter();
    const controller = createChartController(adapter, element, { spec, theme });
    controller.update({ ...spec, series: [{ name: 'A', values: [1, 2, 3] }] }, theme);
    controller.update({ ...spec, series: [{ name: 'B', values: [1, 2, 3] }] }, theme);
    release();
    await flush();
    expect(calls).toEqual(['mount Services dark', 'update B dark']);
  });

  it('disposes a chart that was still loading when the page left', async () => {
    const { adapter, calls, release } = stubAdapter();
    const controller = createChartController(adapter, element, { spec, theme });
    controller.destroy();
    release();
    await flush();
    expect(calls).toEqual(['mount Services dark', 'dispose']);
  });

  it('reports a library that fails to load instead of throwing', async () => {
    const errors: unknown[] = [];
    createChartController(
      { mount: () => Promise.reject(new Error('offline')) },
      element,
      { spec, theme },
      (error) => errors.push(error),
    );
    await flush();
    expect(errors).toHaveLength(1);
  });
});

describe('map', () => {
  const places = (lons: (number | null)[], lats: (number | null)[]): ChartSpec => ({
    type: 'map',
    categories: lons.map((_, index) => `place ${index}`),
    series: [
      { name: 'Longitude', values: lons },
      { name: 'Latitude', values: lats },
    ],
  });

  it.each<[string, ChartSpec, string]>([
    ['one series', { ...places([1], [2]), series: [{ name: 'x', values: [1] }] }, 'exactly two'],
    ['a missing latitude', places([1], [null]), 'latitude missing'],
    ['a longitude past 180', places([181], [2]), 'longitude missing or outside'],
  ])('names the problem of %s', (_name, bad, expected) => {
    expect(chartProblems(bad).join(' ')).toContain(expected);
  });

  it.each<[string, ChartSpec, ReturnType<typeof mapBounds>]>([
    // One place: 5° around it.
    [
      'one place',
      places([11.28], [51.82]),
      [
        [6.28, 56.82],
        [16.28, 46.82],
      ],
    ],
    // A fifth of the span once that is more than 5°.
    [
      'a wide spread',
      places([-50, 50], [0, 10]),
      [
        [-70, 15],
        [70, -5],
      ],
    ],
    // Never past the edge of the world.
    [
      'the edges',
      places([-178, 179], [-88, 89]),
      [
        [-180, 90],
        [180, -90],
      ],
    ],
  ])('frames %s', (_name, map, expected) => {
    const [[west, north], [east, south]] = mapBounds(map);
    const round = (value: number) => Math.round(value * 100) / 100;
    expect([
      [round(west), round(north)],
      [round(east), round(south)],
    ]).toEqual(expected);
  });

  it('draws the places as points on the bundled outline', () => {
    const option = chartOption(places([11.28, -5], [51.82, 40]), theme) as {
      geo: { map: string };
      series: { type: string; coordinateSystem: string; data: unknown[] }[];
    };
    expect(option.geo.map).toBe(WORLD_MAP);
    expect(option.series).toEqual([
      expect.objectContaining({
        type: 'scatter',
        coordinateSystem: 'geo',
        data: [
          { name: 'place 0', value: [11.28, 51.82] },
          { name: 'place 1', value: [-5, 40] },
        ],
      }),
    ]);
  });
});
