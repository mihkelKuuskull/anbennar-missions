<!-- The start page: the political map, countries with missions in colour. Hover one for its name and race, click it to open its missions. -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { loadPoliticalMap, type PoliticalMap } from '../lib/data/political-map';
  import { Loc } from '../lib/localisation';
  import { countryName, countryRaces, type CountryIndex } from '../lib/missions';
  import MapCanvas from './MapCanvas.svelte';

  interface Props {
    countries: CountryIndex;
    onpick: (tag: string) => void;
    ontip: (html: string, event: MouseEvent) => void;
    onmovetip: (event: MouseEvent) => void;
    onhidetip: () => void;
  }
  let { countries, onpick, ontip, onmovetip, onhidetip }: Props = $props();

  let map = $state.raw<PoliticalMap | null>(null);
  let status = $state('');
  let failed = $state(false);
  let view = $state<{ fit(whole?: boolean): void }>();
  let hovered = $state<string | null>(null);

  onMount(() => {
    loadPoliticalMap(text => { status = text; })
      .then(loaded => { map = loaded; status = ''; })
      .catch(error => { console.error(error); status = 'Could not draw the map: ' + (error instanceof Error ? error.message : String(error)); failed = true; });
    return onhidetip;
  });

  function tipHTML(tag: string) {
    const races = countryRaces(tag);
    const race = races ? races.races.map(entry => entry.name).join(', ') : '';
    const culture = races ? Loc.plain(Loc.raw(races.culture) || races.culture) : '';
    return `<div class="maptip"><span class="ticon flag" data-flag="${tag}"></span> <b>${Loc.escape(countryName(tag))}</b></div>`
      + (race ? `<div>Race: <span class="y">${Loc.escape(race)}</span>${culture ? ` <span class="dim">(${Loc.escape(culture)})</span>` : ''}</div>` : '')
      + (countries.has(tag) ? '<div class="dim">Click to see its missions</div>' : '<div class="dim">No missions of its own</div>');
  }

  /** The mouse is over a province: the tip of the country that owns it (sea, nobody's land: none) */
  function onhover(id: number, event: MouseEvent) {
    const tag = map?.owners.get(id) ?? null;
    if (tag !== hovered) {
      hovered = tag;
      if (tag) {
        ontip(tipHTML(tag), event);
      } else {
        onhidetip();
      }
    } else if (tag) {
      onmovetip(event);
    }
  }

  function onleave() {
    hovered = null;
    onhidetip();
  }

  function onprovince(id: number) {
    const tag = map?.owners.get(id);
    if (tag && countries.has(tag)) {
      onpick(tag);
    }
  }
</script>

<section class="main">
  <div class="header">
    <span>Countries with their own missions are coloured</span>
    <span class="dim">Scroll to zoom, drag to move.</span>
    {#if map}<button class="fit" title="Show the whole map" onclick={() => view?.fit(true)}>Whole map</button>{/if}
  </div>
  {#if map}
    <MapCanvas bind:this={view} {map} pointer={!!hovered && countries.has(hovered)} {onhover} {onleave} onpick={onprovince} />
  {:else}
    <div class="viewport"><div class="loading" class:err={failed}>{#if !failed}<span class="spinner"></span>{/if} {status || 'Loading the map…'}</div></div>
  {/if}
</section>

<style>
  .main { flex: 1; display: flex; flex-direction: column; min-width: 0; }
  .header { padding: 8px 14px; border-bottom: 1px solid var(--line); background: var(--panel); display: flex; gap: 14px; align-items: center; flex-wrap: wrap; min-height: 40px; font-size: 13px; }
  .fit { margin-left: auto; }
  .viewport { flex: 1; position: relative; background: #1f2c38; }
  .loading { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: 8px; color: var(--dim); font-size: 13px; }
  .loading.err { color: var(--red); }
  .spinner { width: 14px; height: 14px; border: 2px solid var(--line); border-top-color: var(--gold); border-radius: 50%; animation: spin .8s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
</style>
