<!-- The map with every province a country's missions want taken, opened from the country header. Hover a mission in the
     list to see only its provinces, or a province to see which missions want it; click either to see the mission's
     details over the map, with a button to go to it in the tree. -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { boxOf, drawHighlight, type HighlightGroup } from '../lib/data/map-highlight';
  import { loadPoliticalMap, type PoliticalMap } from '../lib/data/political-map';
  import type { Mission } from '../lib/data';
  import { Loc } from '../lib/localisation';
  import { isOptional, missionProvinces, type MissionProvinces, type Need } from '../lib/mission-provinces';
  import { countryName, missionTitle } from '../lib/missions';
  import Details from './Details.svelte';
  import MapCanvas from './MapCanvas.svelte';
  import Tooltip, { type Tip } from './Tooltip.svelte';

  interface Props {
    tag: string;
    /** the tag it was formed from: its land at the start when the country itself isn't on the map yet */
    origin: string | null;
    /** in the tree's order */
    missions: Mission[];
    onpick: (mission: string) => void;
    onclose: () => void;
  }
  let { tag, origin, missions, onpick, onclose }: Props = $props();

  type Color = [number, number, number];
  const TAKE: Color = [240, 176, 48];
  const rgb = (color: Color) => `rgb(${color.join(',')})`;

  let map = $state.raw<PoliticalMap | null>(null);
  let status = $state('');
  let failed = $state(false);
  let view = $state<{ fit(whole?: boolean, part?: ReturnType<typeof boxOf>): void }>();
  /** the mission hovered in the list: only its provinces are lit */
  let hoveredMission = $state.raw<MissionProvinces | null>(null);
  /** the mission clicked: its details show over the map, and its provinces stay lit when nothing is hovered */
  let detail = $state.raw<MissionProvinces | null>(null);
  let hovered = $state(0);
  let tip = $state<Tip | null>(null);
  /** the missions to choose from after a click on a province more than one wants */
  let menu = $state.raw<{ x: number; y: number; entries: MissionProvinces[] } | null>(null);
  let menuEl = $state<HTMLElement>();

  onMount(() => {
    loadPoliticalMap(text => { status = text; })
      .then(loaded => { map = loaded; status = ''; })
      .catch(error => { console.error(error); status = 'Could not draw the map: ' + (error instanceof Error ? error.message : String(error)); failed = true; });
  });

  const landTag = $derived.by(() => {
    const tags = new Set(map?.owners.values());
    return [tag, origin].find(entry => entry && tags.has(entry)) ?? null;
  });
  const own = $derived(new Set(map && landTag ? [...map.owners].filter(([, owner]) => owner === landTag).map(([id]) => id) : []));

  /** How many more provinces a mission's "any 15 of these" takes, after the ones the country starts with */
  const remaining = (need: Need) => Math.max(0, need.count - [...need.ids].filter(id => own.has(id)).length);

  // what each mission leaves to take on this map: land that can be owned (sea and wasteland come along with whole
  // regions) and isn't already the country's, unless it starts with enough of it
  const wanted = $derived.by(() => {
    if (!map) {
      return [];
    }
    const { water, impassable, provinces } = map;
    return missions.map(mission => missionProvinces(mission, tag, provinces)).filter(entry => entry !== null).map(entry => {
      const needed = (id: number) => {
        const needs = entry.needs.filter(({ ids }) => ids.has(id));
        return !needs.length || needs.some(need => remaining(need) > 0);
      };
      return { entry, take: [...entry.take].filter(id => !water.has(id) && !impassable.has(id) && !own.has(id) && needed(id)) };
    });
  });
  const listed = $derived(wanted.filter(({ take }) => take.length));
  // the ones that name no provinces; those that name only land it starts with have nothing to show
  const offMap = $derived(wanted.filter(({ entry }) => !entry.take.size));

  // a loose choice from a large part of the world ("any 10 ports in Asia or Africa") would drown out the rest: the
  // map only shows it while its mission is hovered in the list
  const WIDE = 150;
  const isWide = ({ entry, take }: { entry: MissionProvinces; take: number[] }) =>
    take.filter(id => isOptional(entry, id)).length > WIDE;
  const overview = $derived(listed.map(item => isWide(item)
    ? { ...item, take: item.take.filter(id => !isOptional(item.entry, id)) } : item));

  const allTake = $derived([...new Set(overview.flatMap(({ take }) => take))]);
  // provinces no mission needs for certain ("any 15 of these") are tinted less
  const firm = $derived(new Set(wanted.flatMap(({ entry, take }) => take.filter(id => !isOptional(entry, id)))));
  // what a province shows when it's hovered: every mission that wants it
  const byProvince = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local working data, not state
    const result = new Map<number, MissionProvinces[]>();
    for (const { entry, take } of overview) {
      for (const id of take) {
        (result.get(id) ?? result.set(id, []).get(id)!).push(entry);
      }
    }
    return result;
  });

  const groups = $derived.by((): HighlightGroup[] => {
    const takeGroups = (ids: number[], isFirm: (id: number) => boolean): HighlightGroup[] => [
      { label: 'Some of these', color: TAKE, ids: ids.filter(id => !isFirm(id)), tint: 0.25, base: 0.4 },
      { label: 'To take', color: TAKE, ids: ids.filter(isFirm), tint: 0.65, base: 0.6 },
    ];
    const focused = hoveredMission ?? detail;
    if (focused) {
      const mission = wanted.find(({ entry }) => entry === focused);
      return takeGroups(mission?.take ?? [], id => !isOptional(focused, id));
    }
    return takeGroups(allTake, id => firm.has(id));
  });
  const highlight = $derived(map ? drawHighlight(map, groups) : null);
  const focus = $derived(map ? boxOf(map, [...own, ...allTake]) : null);

  const title = (entry: MissionProvinces) => Loc.escape(missionTitle(entry.mission));
  /** "15 of these 20" when a mission doesn't need every one of the provinces it names */
  function needNote(entry: MissionProvinces, id: number) {
    const need = entry.needs.find(({ ids }) => ids.has(id));
    const parts = [need ? `any ${need.count} of ${need.ids.size}` : '', entry.partial ? 'with other conditions' : ''].filter(Boolean);
    return parts.length ? ` <span class="dim">(${parts.join(', ')})</span>` : '';
  }

  const MAX_TIP = 12;
  function tipHTML(id: number) {
    const name = Loc.raw('PROV' + id);
    const owner = map?.owners.get(id);
    const entries = byProvince.get(id) ?? [];
    const line = (entry: MissionProvinces) =>
      `<div><span style="color:${rgb(TAKE)}">■</span> ${title(entry)}${needNote(entry, id)}</div>`;
    return `<div><b>${name !== undefined ? Loc.format(name) : 'Province ' + id}</b> <span class="dim">#${id}</span></div>`
      + (map?.water.has(id) ? '<div class="dim">Sea or lake</div>'
        : `<div>Owner at the start: ${owner ? `<span class="ticon flag" data-flag="${owner}"></span> <span class="y">${Loc.escape(countryName(owner))}</span>` : '<span class="dim">nobody</span>'}</div>`)
      + (entries.length ? '<div class="dim" style="margin-top:6px">Wanted by:</div>' + entries.slice(0, MAX_TIP).map(line).join('') : '')
      + (entries.length > MAX_TIP ? `<div class="dim">and ${entries.length - MAX_TIP} more</div>` : '');
  }

  function onhover(id: number, event: MouseEvent) {
    if (menu) {
      return;
    }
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

  /** A mission clicked on the map or in the list: its details open over the map */
  function showDetail(entry: MissionProvinces) {
    menu = null;
    onleave();
    detail = entry;
  }

  function onprovince(id: number, event: MouseEvent) {
    const entries = byProvince.get(id) ?? [];
    if (menu || !entries.length) {
      menu = null;
    } else if (entries.length === 1) {
      showDetail(entries[0]);
    } else {
      onleave();
      menu = { x: event.clientX, y: event.clientY, entries };
    }
  }

  // keep the menu inside the window
  $effect(() => {
    if (menu && menuEl) {
      menuEl.style.left = Math.max(8, Math.min(menu.x, innerWidth - menuEl.offsetWidth - 8)) + 'px';
      menuEl.style.top = Math.max(8, Math.min(menu.y, innerHeight - menuEl.offsetHeight - 8)) + 'px';
    }
  });

  function onbackdrop(event: MouseEvent) {
    if (event.target === event.currentTarget) {
      onclose();
    }
  }

  // Escape closes the menu, then the details, then this window, not the panel behind it
  function onkeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      if (menu) {
        menu = null;
      } else if (detail) {
        detail = null;
      } else {
        onclose();
      }
    }
  }

  /** "5 to take", or "15 of 40" when any 15 will do */
  function toTake(entry: MissionProvinces, take: number[]) {
    if (take.length === 1) {
      return '1 to take';
    }
    if (entry.partial) {
      return `some of ${take.length}`;
    }
    const required = take.filter(id => !isOptional(entry, id)).length + entry.needs.reduce((sum, need) => sum + remaining(need), 0);
    return required < take.length ? `${required} of ${take.length}` : `${take.length} to take`;
  }

  function zoomTo(ids: number[]) {
    if (map) {
      view?.fit(false, boxOf(map, ids));
    }
  }

  const count = (amount: number) => `${amount} ${amount === 1 ? 'province' : 'provinces'}`;
</script>

<svelte:window onkeydowncapture={onkeydown} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="backdrop" onclick={onbackdrop}>
  <div class="window" role="dialog" aria-modal="true" aria-label="Conquest map" tabindex="-1">
    <div class="bar">
      <span class="title">{countryName(tag)}: conquest map</span>
      {#if map}
        <span class="legend"><span class="swatch" style:background={rgb(TAKE)}></span>To take <span class="dim">({count(firm.size)})</span></span>
        {#if allTake.length > firm.size}
          <span class="legend" title="Missions need only some of these, like any 15 provinces of a region"><span class="swatch" style:background="{rgb(TAKE).replace(')', ' / 35%)').replaceAll(',', ' ')}" style:border-color={rgb(TAKE)}></span>Some of these <span class="dim">({count(allTake.length - firm.size)})</span></span>
        {/if}
      {/if}
      <span class="tools">
        {#if map}
          {#if detail}<button title="Select this mission in the tree" onclick={() => onpick(detail!.mission.name)}>Show in tree</button>{/if}
          {#if focus}<button title="Zoom back to the missions' provinces" onclick={() => view?.fit()}>Zoom to missions</button>{/if}
          <button title="Show the whole map" onclick={() => view?.fit(true)}>Whole map</button>
        {/if}
        <button class="close" title="Close (Esc)" onclick={onclose}>×</button>
      </span>
    </div>
    {#if map}
      <div class="content">
        <div class="list" role="group" aria-label="Missions" onmouseleave={() => { hoveredMission = null; }}>
          {#each listed as item (item.entry.mission.name)}
            {@const { entry, take } = item}
            <div class="row">
              <button class="entry" title={isWide(item) ? 'It can be met in much of the world, so those provinces only show while you hover it here' : null}
                onmouseenter={() => { hoveredMission = entry; }} onfocus={() => { hoveredMission = entry; }} onblur={() => { hoveredMission = null; }}
                onclick={() => showDetail(entry)}>
                <span>{missionTitle(entry.mission)}</span>
                <span class="dim">{toTake(entry, take)}</span>
              </button>
              <button class="zoom" title="Zoom to this mission's provinces" aria-label="Zoom to {missionTitle(entry.mission)}"
                onmouseenter={() => { hoveredMission = entry; }} onclick={() => zoomTo(take)}>⌖</button>
            </div>
          {:else}
            <div class="dim none">No mission asks for provinces to take.</div>
          {/each}
          {#if offMap.length}
            <div class="off" title="Which provinces these want depends on how the game goes">Not shown on the map</div>
            {#each offMap as { entry } (entry.mission.name)}
              <button class="entry dim" onmouseenter={() => { hoveredMission = null; }} onclick={() => showDetail(entry)}>{missionTitle(entry.mission)}</button>
            {/each}
          {/if}
        </div>
        <MapCanvas bind:this={view} {map} {highlight} {focus} pointer={byProvince.has(hovered)} {onhover} {onleave} onpick={onprovince} />
        {#if detail}
          <div class="over">
            <Details mission={detail.mission} onclose={() => { detail = null; }} />
          </div>
        {/if}
      </div>
    {:else}
      <div class="loading" class:err={failed}>{#if !failed}<span class="spinner"></span>{/if} {status || 'Loading the map…'}</div>
    {/if}
  </div>
</div>

{#if menu}
  <div class="menu" bind:this={menuEl}>
    <div class="dim">Go to mission</div>
    {#each menu.entries as entry (entry.mission.name)}
      <button class="entry" onclick={() => showDetail(entry)}>{missionTitle(entry.mission)}</button>
    {/each}
  </div>
{/if}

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
  .content { flex: 1; display: flex; min-height: 0; position: relative; }
  /* the mission's details laid over the right of the map, so the map keeps its size */
  .over { position: absolute; top: 0; right: 0; bottom: 0; display: flex; z-index: 1; box-shadow: -6px 0 18px #000a; }
  .list { width: 280px; flex-shrink: 0; overflow: auto; padding: 6px; border-right: 1px solid var(--line); }
  .entry { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; width: 100%; padding: 4px 8px; background: none; border-color: transparent; text-align: left; }
  .entry .dim { flex-shrink: 0; font-size: 12px; }
  .entry:hover, .entry:focus-visible { background: var(--panel2); }
  .row { display: flex; align-items: stretch; }
  .row .entry { flex: 1; min-width: 0; }
  .zoom { padding: 0 6px; background: none; border-color: transparent; color: var(--dim); font-size: 16px; line-height: 1; }
  .zoom:hover { color: var(--gold); }
  .off { margin: 10px 8px 4px; padding-top: 8px; border-top: 1px solid var(--line); color: var(--gold); }
  .none { padding: 6px 8px; }
  .menu { position: fixed; z-index: 310; min-width: 180px; max-width: 340px; max-height: 60vh; overflow: auto; padding: 6px; font-size: 13px;
    background: var(--panel); border: 1px solid #806a3a; border-radius: 6px; box-shadow: 0 6px 24px #000a; }
  .menu > .dim { padding: 2px 8px 4px; }
  .loading { flex: 1; display: flex; align-items: center; justify-content: center; gap: 8px; color: var(--dim); background: #1f2c38; }
  .loading.err { color: var(--red); }
  .spinner { width: 14px; height: 14px; border: 2px solid var(--line); border-top-color: var(--gold); border-radius: 50%; animation: spin .8s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
</style>
