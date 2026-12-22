<script lang="ts">
  import { PlaceMap, type MapPlace } from '@divportal/ui-kit';

  // A name as a BrAPI server could send it: it must stay text in the tooltip and the table.
  const places: MapPlace[] = [
    { name: 'Gatersleben', longitude: 11.28, latitude: 51.82 },
    { name: '<img src=x onerror="window.__hacked=1">Field', longitude: 13.4, latitude: 52.52 },
    { name: 'Off the map', longitude: 200, latitude: 0 },
  ];
  let chosen = $state('none');
</script>

<h1 class="mb-4 text-2xl font-bold">Maps</h1>
<div class="flex flex-col gap-8">
  <PlaceMap
    {places}
    label="Field sites"
    onselect={(index: number) => (chosen = places[index]?.name ?? 'none')}
  />
  <p data-testid="chosen">{chosen}</p>
  <PlaceMap
    places={[{ name: 'Collecting site', longitude: -93.7, latitude: 42.03 }]}
    label="One collecting site"
    size="sm"
  />
</div>
