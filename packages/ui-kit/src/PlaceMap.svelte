<script lang="ts">
  // A map of places on OpenStreetMap (DivPortal ADR-0007), with its text alternative. Leaflet draws it, loaded when the
  // first map mounts, so a page without a map never downloads it. Each place is a circle with its name as a tooltip;
  // the map frames all of them. The map pans with the arrow keys and zooms with plus and minus once it has focus, and the
  // same places are always available as a table behind the "Show the places as a table" button, where a place that can
  // be chosen is a button.
  //
  // Leaflet sets its positions through the CSS object model, never a `style` attribute, and the circles are SVG
  // attributes, so the page's Content-Security-Policy stays as strict as it is; `img-src` allows OSM's tile origin.
  import 'leaflet/dist/leaflet.css';
  import type { LayerGroup, Map as LeafletMap } from 'leaflet';
  import { onMount } from 'svelte';
  import { themeFromElement } from './chart.ts';
  import { getShell } from './context.ts';
  import {
    drawable,
    FIT_MAX_ZOOM,
    OSM_ATTRIBUTION,
    OSM_TILES,
    TILE_REFERRER_POLICY,
    type MapPlace,
  } from './place-map.ts';

  let {
    places,
    label,
    size = 'md',
    onselect,
  }: {
    places: readonly MapPlace[];
    /** What the map shows, in a few words: its name for a screen reader and the caption of its table. */
    label: string;
    size?: 'sm' | 'md' | 'lg';
    /** A place was chosen (its circle clicked, or its button in the table): its index in `places`. */
    onselect?: (index: number) => void;
  } = $props();
  const { t, locale } = getShell();

  let element = $state<HTMLElement>();
  let showTable = $state(false);
  let failed = $state(false);
  const tableId = $props.id();
  const hintId = `${tableId}-hint`;
  const shown = $derived(drawable(places));
  const height = { sm: 'h-56', md: 'h-80', lg: 'h-96' } as const;
  const degrees = $derived(new Intl.NumberFormat(locale(), { maximumFractionDigits: 4 }));

  let leaflet: typeof import('leaflet') | undefined;
  let map: LeafletMap | undefined;
  let layer: LayerGroup | undefined;

  function draw(now: typeof shown) {
    if (!leaflet || !map || !layer) return;
    const L = leaflet;
    layer.clearLayers();
    const color = themeFromElement(document.documentElement).palette[0];
    for (const { place, index } of now) {
      // The name comes from the BrAPI server: a text node, so Leaflet never reads it as HTML.
      const tip = document.createElement('span');
      tip.textContent = place.name;
      const circle = L.circleMarker([place.latitude, place.longitude], {
        radius: 7,
        color,
        weight: 2,
        fillColor: color,
        fillOpacity: 0.5,
      }).bindTooltip(tip);
      circle.on('click', () => onselect?.(index));
      circle.addTo(layer);
    }
    if (now.length > 0)
      map.fitBounds(L.latLngBounds(now.map(({ place }) => [place.latitude, place.longitude])), {
        padding: [24, 24],
        maxZoom: FIT_MAX_ZOOM,
      });
    else map.setView([20, 0], 1);
  }

  onMount(() => {
    const target = element!;
    let stopped = false;
    let resizer: ResizeObserver | undefined;
    void (async () => {
      try {
        const L = await import('leaflet');
        if (stopped) return;
        leaflet = L;
        // The wheel scrolls the page, not the map: the buttons, a double click, a pinch and the keyboard zoom it.
        map = L.map(target, { scrollWheelZoom: false, worldCopyJump: true });
        // The credit OSM requires, without Leaflet's own prefix.
        map.attributionControl.setPrefix(false);
        L.tileLayer(OSM_TILES, {
          attribution: OSM_ATTRIBUTION,
          maxZoom: 19,
          referrerPolicy: TILE_REFERRER_POLICY,
        }).addTo(map);
        layer = L.layerGroup().addTo(map);
        draw(shown);
        resizer = new ResizeObserver(() => map?.invalidateSize());
        resizer.observe(target);
      } catch {
        failed = true;
      }
    })();
    return () => {
      stopped = true;
      resizer?.disconnect();
      map?.remove();
      map = undefined;
    };
  });

  $effect(() => {
    const now = shown;
    draw(now);
  });
</script>

<figure class="flex flex-col items-stretch justify-start gap-2">
  <div
    bind:this={element}
    role="region"
    aria-label={label}
    aria-describedby={hintId}
    class={[
      'place-map focus-visible:outline-primary isolate z-0 w-full rounded outline-offset-2',
      height[size],
      failed && 'hidden',
    ]}
  ></div>
  <p id={hintId} class="sr-only">{t('kit.map.keys')}</p>
  {#if failed}<p role="alert" class="text-error">{t('kit.map.failed')}</p>{/if}
  <div class="flex items-center gap-3">
    <button
      type="button"
      class="btn btn-ghost btn-sm"
      aria-expanded={showTable}
      aria-controls={tableId}
      onclick={() => (showTable = !showTable)}
    >
      {showTable ? t('kit.map.hideTable') : t('kit.map.showTable')}
    </button>
    <p class="text-xs opacity-80">{t('kit.map.external')}</p>
  </div>
  <!-- A table wider than its box scrolls, and a scrolling region must take focus or a keyboard cannot reach what is off screen. -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div
    id={tableId}
    hidden={!showTable}
    class="max-h-72 shrink-0 overflow-auto"
    role="region"
    aria-label={label}
    tabindex="0"
  >
    <table class="table table-sm">
      <caption class="sr-only">{label}</caption>
      <thead class="text-base-content">
        <tr>
          <th scope="col">{t('kit.map.place')}</th>
          <th scope="col">{t('kit.map.latitude')}</th>
          <th scope="col">{t('kit.map.longitude')}</th>
        </tr>
      </thead>
      <tbody>
        {#each shown as { place, index } (index)}
          <tr>
            <th scope="row">
              {#if onselect}
                <button type="button" class="link" onclick={() => onselect(index)}>
                  {place.name}
                </button>
              {:else}{place.name}{/if}
            </th>
            <td class="tabular-nums">{degrees.format(place.latitude)}°</td>
            <td class="tabular-nums">{degrees.format(place.longitude)}°</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</figure>
