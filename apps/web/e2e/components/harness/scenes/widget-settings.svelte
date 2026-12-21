<script lang="ts">
  // The settings form of a dashboard widget (`WidgetSettings`). The JSON Schema is what `z.toJSONSchema` writes for a widget with a
  // range, a toggle, a choice and a list it keeps for itself. `?bad` opens it on a configuration that breaks the schema. What "Apply" gives
  // the widget is shown as JSON.
  import { WidgetSettings } from '@divportal/ui-kit';

  const schema = {
    type: 'object',
    properties: {
      range: { type: 'string', enum: ['3m', '6m', '1y', '2y', 'all'], default: '1y' },
      cumulative: { type: 'boolean', default: false },
      layout: { type: 'string', enum: ['compact', 'wide'], default: 'compact' },
      hidden: { type: 'array', maxItems: 14, items: { type: 'string', pattern: '^[0-9a-f]{12}$' } },
    },
  };
  const bad = new URLSearchParams(window.location.search).has('bad');
  const config = {
    range: '1y',
    cumulative: false,
    layout: 'compact',
    hidden: bad ? ['not hex'] : ['0123456789ab'],
  };
  let applied = $state<string>('');
  let closed = $state(false);
</script>

<h1 class="mb-4 text-2xl font-bold">Widget settings</h1>
<WidgetSettings
  {schema}
  {config}
  onapply={(next) => (applied = JSON.stringify(next))}
  onclose={() => (closed = true)}
/>
<p data-testid="applied">{applied}</p>
<p data-testid="closed">{closed ? 'closed' : 'open'}</p>
