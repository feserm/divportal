<script lang="ts">
  import { Chart, type ChartSpec } from '@divportal/ui-kit';

  const categories = ['2021', '2022', '2023', '2024'];
  const line: ChartSpec = {
    type: 'line',
    categories,
    series: [
      { name: 'Services', values: [4, 9, 15, 21] },
      { name: 'Users', values: [2, 5, null, 12] },
    ],
    unit: 'items',
  };
  const bar: ChartSpec = { ...line, type: 'bar' };
  const boxes: ChartSpec = {
    type: 'boxplot',
    categories: ['Study A', 'Study B', 'Study C'],
    series: [],
    boxes: [
      { n: 12, low: 61, q1: 70, median: 74.5, q3: 80, high: 88, outliers: [] },
      {
        n: 11,
        low: 58,
        q1: 66,
        median: 71,
        q3: 75,
        high: 83,
        outliers: [{ value: 104, label: 'Plot 7 · HOR 1000' }],
      },
      { n: 9, low: 64, q1: 69, median: 73, q3: 78, high: 85, outliers: [] },
    ],
    highlight: [1],
    unit: 'cm',
  };
  const histogram: ChartSpec = {
    type: 'bar',
    categories: ['60–70', '70–80', '80–90', '90–100', '100–110'],
    series: [{ name: 'Units', values: [8, 14, 6, 0, 1] }],
    highlight: [0, 4],
  };
  const radar: ChartSpec = {
    type: 'radar',
    categories: ['Findable', 'Accessible', 'Interoperable', 'Reusable'],
    series: [{ name: 'Maturity', values: [3, 4, 2, 5] }],
    max: 5,
  };
</script>

<h1 class="mb-4 text-2xl font-bold">Charts</h1>
<div class="flex flex-col gap-8">
  <Chart spec={line} label="Services and users per year" />
  <Chart spec={bar} label="Services and users per year, as bars" size="sm" />
  <Chart spec={radar} label="Maturity per principle" size="sm" />
  <Chart spec={boxes} label="Plant height per study" size="sm" />
  <Chart spec={histogram} label="Plant height, histogram" size="sm" />
  <Chart
    spec={{ ...line, series: [{ name: 'Short', values: [1] }] }}
    label="A broken chart"
    size="sm"
  />
</div>
