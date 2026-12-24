import { describe, expect, it } from 'vitest';
import {
  chartProblems,
  createChartController,
  tableOf,
  type ChartAdapter,
  type ChartHandle,
  type ChartSpec,
  type ChartTheme,
} from './chart.ts';
import { chartOption } from './chart-echarts.ts';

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

describe('box plots', () => {
  const boxes: ChartSpec = {
    type: 'boxplot',
    categories: ['Study A', 'Study B'],
    series: [],
    boxes: [
      { n: 5, low: 1, q1: 2, median: 3, q3: 4, high: 5, outliers: [] },
      {
        n: 6,
        low: 2,
        q1: 3,
        median: 3.5,
        q3: 4,
        high: 5,
        outliers: [{ value: 12.25, label: 'plot 7 · HOR 1' }],
      },
    ],
    highlight: [1],
    unit: 'cm',
  };

  it('accepts boxes and names a broken one', () => {
    expect(chartProblems(boxes)).toEqual([]);
    expect(chartProblems({ ...boxes, boxes: boxes.boxes!.slice(1) }).join(' ')).toContain(
      '1 boxes for 2 categories',
    );
    const unordered = { n: 1, low: 3, q1: 2, median: 3, q3: 4, high: 5, outliers: [] };
    expect(chartProblems({ ...boxes, boxes: [unordered, unordered] }).join(' ')).toContain(
      'low ≤ q1',
    );
  });

  it('has one table row per box, with its outliers, and says which is highlighted', () => {
    const table = tableOf(boxes, 'Study', 'en', {
      n: 'n',
      low: 'low',
      q1: 'q1',
      median: 'median',
      q3: 'q3',
      high: 'high',
      outliers: 'outliers',
      highlighted: 'highlighted',
    });
    expect(table.headers).toEqual(['Study', 'n', 'low', 'q1', 'median', 'q3', 'high', 'outliers']);
    expect(table.rows[0]).toEqual(['Study A', '5', '1 cm', '2 cm', '3 cm', '4 cm', '5 cm', '–']);
    expect(table.rows[1]![0]).toBe('Study B (highlighted)');
    expect(table.rows[1]![7]).toBe('12.25 cm (plot 7 · HOR 1)');
  });

  it('draws boxes and outliers, and outlines a highlighted box in Electric Lime', () => {
    const option = chartOption(boxes, theme) as {
      series: { type: string; data: { value: number[]; itemStyle?: { borderColor: string } }[] }[];
    };
    expect(option.series.map((series) => series.type)).toEqual(['boxplot', 'scatter']);
    expect(option.series[0]!.data[0]!.value).toEqual([1, 2, 3, 4, 5]);
    expect(option.series[0]!.data[1]!.itemStyle?.borderColor).toBe('#ccff33');
    expect(option.series[1]!.data.map((point) => point.value)).toEqual([[1, 12.25]]);
  });

  it('outlines a highlighted bar of every series', () => {
    const option = chartOption({ ...spec, type: 'bar', highlight: [1] }, theme) as {
      series: { data: unknown[] }[];
    };
    for (const series of option.series)
      expect(series.data[1]).toMatchObject({ itemStyle: { borderColor: '#ccff33' } });
  });
});
