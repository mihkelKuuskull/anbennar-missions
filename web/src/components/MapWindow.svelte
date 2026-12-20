<!-- The map with some places lit up, opened from a place named in the Details panel or an event: the rest of the
     map is dimmed and it starts zoomed in on them. Hover a province for its name and who owns it at the start. -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { boxOf, drawHighlight, type Highlight, type HighlightGroup } from '../lib/data/map-highlight';
  import { loadPoliticalMap, type PoliticalMap } from '../lib/data/political-map';
  import { Loc } from '../lib/localisation';
  import { countryName } from '../lib/missions';
  import MapCanvas from './MapCanvas.svelte';
  import Tooltip, { type Tip } from './Tooltip.svelte';

  interface Props {
    title: string;
    groups: HighlightGroup[];
    onclose: () => void;
  }
  let { title, groups, onclose }: Props = $props();

  let map = $state.raw<PoliticalMap | null>(null);
  let status = $state('');
  let failed = $state(false);
  let view = $state<{ fit(whole?: boolean): void }>();
  let tip = $state<Tip | null>(null);
  let hovered = 0;

  onMount(() => {
    loadPoliticalMap(text => { status = text; })
      .then(loaded => { map = loaded; status = ''; })
      .catch(error => { console.error(error); status = 'Could not draw the map: ' + (error instanceof Error ? error.message : String(error)); failed = true; });
  });

  const highlight = $derived<Highlight | null>(map ? drawHighlight(map, groups) : null);
  const focus = $derived(map ? boxOf(map, groups.flatMap(group => group.ids)) : null);
  const rgb = (color: number[]) => `rgb(${color.join(',')})`;

  function tipHTML(id: number) {
    const name = Loc.raw('PROV' + id);
    const owner = map?.owners.get(id);
    const inGroups = groups.filter(group => group.ids.includes(id));
    return `<div class="maptip"><b>${name !== undefined ? Loc.format(name) : 'Province ' + id}</b> <span class="dim">#${id}</span></div>`
      + (map?.water.has(id) ? '<div class="dim">Sea or lake</div>'
        : `<div>Owner at the start: ${owner ? `<span class="y">${Loc.escape(countryName(owner))}</span> <span class="dim">${owner}</span>` : '<span class="dim">nobody</span>'}</div>`)
      + (groups.length > 1 ? inGroups.map(group => `<div style="color:${rgb(group.color)}">${Loc.escape(group.label)}</div>`).join('') : '');
  }

  function onhover(id: number, event: MouseEvent) {
    if (id !== hovered) {
      hovered = id;
      tip = id ? { html: tipHTML(id), x: event.clientX, y: event.clientY, hint: '' } : null;
    } else if (tip) {
      tip = { ...tip, x: event.clientX, y: event.clientY };
    }
  }

  function onleave() {
    hovered = 0;
    tip = null;
  }

  function onbackdrop(event: MouseEvent) {
    if (event.target === event.currentTarget) {
      onclose();
    }
  }

  // Escape closes this window only, not the windows and panel behind it
  function onkeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onclose();
    }
  }
</script>

<svelte:window onkeydowncapture={onkeydown} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="backdrop" onclick={onbackdrop}>
  <div class="window" role="dialog" aria-modal="true" tabindex="-1">
    <div class="bar">
      <span class="title">{title}</span>
      {#each groups as group (group.label)}
        <span class="legend"><span class="swatch" style:background={rgb(group.color)}></span>{group.label}
          <span class="dim">({group.ids.length} {group.ids.length === 1 ? 'province' : 'provinces'})</span></span>
      {/each}
      {#if map && !focus}<span class="dim">None of these provinces is on the map.</span>{/if}
      <span class="tools">
        {#if map}
          {#if focus}<button title="Zoom back to the highlighted provinces" onclick={() => view?.fit()}>Zoom to place</button>{/if}
          <button title="Show the whole map" onclick={() => view?.fit(true)}>Whole map</button>
        {/if}
        <button class="close" title="Close (Esc)" onclick={onclose}>×</button>
      </span>
    </div>
    {#if map}
      <MapCanvas bind:this={view} {map} {highlight} {focus} {onhover} {onleave} />
    {:else}
      <div class="loading" class:err={failed}>{#if !failed}<span class="spinner"></span>{/if} {status || 'Loading the map…'}</div>
    {/if}
  </div>
</div>

<Tooltip {tip} />

<style>
  .backdrop { position: fixed; inset: 0; z-index: 250; background: #0009; display: flex; align-items: center; justify-content: center; }
  .window { width: calc(100vw - 64px); height: calc(100vh - 64px); display: flex; flex-direction: column; overflow: hidden;
    background: rgba(18,15,11,.98); border: 1px solid #806a3a; border-radius: 6px; box-shadow: 0 10px 40px #000c; font-size: 13px; }
  .bar { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; padding: 8px 10px 8px 14px; border-bottom: 1px solid var(--line); }
  .title { color: var(--gold); font-size: 16px; font-weight: 700; }
  .legend { display: inline-flex; align-items: center; gap: 6px; }
  .swatch { width: 12px; height: 12px; border-radius: 2px; border: 1px solid #0008; }
  .tools { margin-left: auto; display: flex; gap: 8px; align-items: center; }
  .close { padding: 0 8px; font-size: 18px; }
  .loading { flex: 1; display: flex; align-items: center; justify-content: center; gap: 8px; color: var(--dim); background: #1f2c38; }
  .loading.err { color: var(--red); }
  .spinner { width: 14px; height: 14px; border: 2px solid var(--line); border-top-color: var(--gold); border-radius: 50%; animation: spin .8s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
</style>
