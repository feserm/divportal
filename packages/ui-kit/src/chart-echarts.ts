// The ECharts adapter. This is the only file that names ECharts. It is loaded when the first chart mounts
// (`import('./chart-echarts.ts')`), and it pulls only the parts that line, bar, radar and box plots need, so the
// weight of the library stays out of every page without a chart. The SVG renderer draws real elements the
// theme and a screen magnifier can work with, and needs no inline style.
import {
  HIGHLIGHT,
  radarMax,
  seriesStyle,
  type ChartAdapter,
  type ChartHandle,
  type ChartSpec,
  type ChartTheme,
} from './chart.ts';

/** The options ECharts is given for a spec and a theme. Plain data, so a test can read it. */
export function chartOption(spec: ChartSpec, theme: ChartTheme): Record<string, unknown> {
  const unit = spec.unit ? ` ${spec.unit}` : '';
  const base = {
    animation: !theme.reducedMotion,
    color: [...theme.palette],
    backgroundColor: 'transparent',
    textStyle: { color: theme.text },
    // The legend is HTML beside the chart (`Chart.svelte`): it wraps at any width, where the library's legend drew over the axis once its
    // entries took more than one line.
    // The tooltip follows the theme too (the legacy chart's did not: a white box with dark text on a dark page).
    tooltip: {
      // Drawn inside the SVG: the HTML tooltip builds its content with `style` attributes, which the page's Content-Security-Policy refuses.
      renderMode: 'richText',
      trigger: spec.type === 'radar' || spec.type === 'boxplot' ? 'item' : 'axis',
      valueFormatter: (value: unknown) => `${String(value)}${unit}`,
      backgroundColor: theme.background,
      borderColor: theme.grid,
      textStyle: { color: theme.text },
      axisPointer: { lineStyle: { color: theme.grid } },
    },
  };
  if (spec.type === 'radar') {
    return {
      ...base,
      radar: {
        indicator: spec.categories.map((name) => ({ name, max: radarMax(spec) })),
        axisName: { color: theme.text },
        splitLine: { lineStyle: { color: theme.grid } },
        splitArea: { show: false },
        axisLine: { lineStyle: { color: theme.grid } },
      },
      series: [
        {
          type: 'radar',
          data: spec.series.map((series) => ({ name: series.name, value: [...series.values] })),
        },
      ],
    };
  }
  const highlight = theme.highlight ?? HIGHLIGHT;
  const marked = new Set(spec.highlight ?? []);
  // The highlight is an outline around what the page points out, never a fill: Electric Lime stays out of the series colours.
  const outline = { borderColor: highlight, borderWidth: 3 };
  const categoryAxis = {
    type: 'category',
    data: [...spec.categories],
    axisLine: { lineStyle: { color: theme.grid } },
    axisLabel: { color: theme.text },
  };
  if (spec.type === 'boxplot') {
    const color = theme.palette[0] ?? theme.text;
    return {
      ...base,
      grid: { left: 48, right: 16, top: 24, bottom: 32 },
      xAxis: categoryAxis,
      yAxis: {
        type: 'value',
        scale: true,
        axisLabel: { color: theme.text },
        splitLine: { lineStyle: { color: theme.grid, type: 'dashed' } },
      },
      series: [
        {
          name: 'boxes',
          type: 'boxplot',
          // A light fill of the series colour, so the median line and the outline stay visible in both themes.
          itemStyle: { color: theme.background, borderColor: color, borderWidth: 2 },
          data: (spec.boxes ?? []).map((box, index) => ({
            value: [box.low, box.q1, box.median, box.q3, box.high],
            ...(marked.has(index) ? { itemStyle: { ...outline, color: theme.background } } : {}),
          })),
        },
        {
          name: 'outliers',
          type: 'scatter',
          symbol: 'circle',
          symbolSize: 7,
          itemStyle: { color },
          data: (spec.boxes ?? []).flatMap((box, index) =>
            box.outliers.map((outlier) => ({
              value: [index, outlier.value],
              ...(outlier.label ? { name: outlier.label } : {}),
            })),
          ),
        },
      ],
    };
  }
  const secondary = spec.series.some((series) => series.secondary === true);
  const valueAxis = (opposite: boolean) => ({
    type: 'value',
    axisLabel: { color: theme.text },
    axisLine: { show: opposite, lineStyle: { color: theme.grid } },
    // Only the first axis draws grid lines, or the two sets would not line up. Dashed and quiet, so the lines of the data stand out.
    splitLine: { show: !opposite, lineStyle: { color: theme.grid, type: 'dashed' } },
    ...(opposite ? { position: 'right' } : {}),
  });
  return {
    ...base,
    grid: {
      left: 48,
      right: secondary ? 48 : 16,
      top: 24,
      bottom: 32,
    },
    xAxis: categoryAxis,
    yAxis: secondary ? [valueAxis(false), valueAxis(true)] : valueAxis(false),
    series: spec.series.map((series, index) => {
      const style = seriesStyle(series, index, theme.palette);
      return {
        name: series.name,
        type: spec.type,
        data:
          spec.type === 'bar' && marked.size > 0
            ? series.values.map((value, at) =>
                marked.has(at) ? { value, itemStyle: { ...outline, color: style.color } } : value,
              )
            : [...series.values],
        color: style.color,
        ...(secondary ? { yAxisIndex: series.secondary === true ? 1 : 0 } : {}),
        ...(spec.type === 'line'
          ? {
              // The marker is the second cue beside the colour; the line is 2 px, dashed on the second axis.
              symbol: style.marker,
              symbolSize: 7,
              lineStyle: { width: 2, type: style.line },
              emphasis: { focus: 'series' },
            }
          : {}),
      };
    }),
  };
}

export const echartsAdapter: ChartAdapter = {
  async mount(element, spec, theme, events): Promise<ChartHandle> {
    const [core, charts, components, renderers] = await Promise.all([
      import('echarts/core'),
      import('echarts/charts'),
      import('echarts/components'),
      import('echarts/renderers'),
    ]);
    core.use([
      charts.LineChart,
      charts.BarChart,
      charts.RadarChart,
      charts.BoxplotChart,
      charts.ScatterChart,
      components.GridComponent,
      components.TooltipComponent,
      components.LegendComponent,
      components.RadarComponent,
      renderers.SVGRenderer,
    ]);
    const chart = core.init(element, undefined, { renderer: 'svg' });
    if (events?.select) {
      const select = events.select;
      chart.on('click', 'series', (point: { dataIndex?: number }) => {
        if (typeof point.dataIndex === 'number') select(point.dataIndex);
      });
    }
    const draw = (next: ChartSpec, nextTheme: ChartTheme) =>
      // `notMerge`: a changed type or theme replaces what was drawn instead of mixing with it.
      chart.setOption(chartOption(next, nextTheme) as never, { notMerge: true });
    draw(spec, theme);
    return {
      update: (next, nextTheme) => draw(next, nextTheme),
      resize: () => chart.resize(),
      showTip: (index) =>
        chart.dispatchAction(
          index === null
            ? { type: 'hideTip' }
            : { type: 'showTip', seriesIndex: 0, dataIndex: index },
        ),
      toSvg: () => chart.renderToSVGString({ useViewBox: true }),
      dispose: () => chart.dispose(),
    };
  },
};
