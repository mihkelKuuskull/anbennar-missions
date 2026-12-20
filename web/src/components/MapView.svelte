<!-- The start page: the political map, countries with missions in colour. Hover one for its name and race, click it to open its missions. -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { loadPoliticalMap, type PoliticalMap } from '../lib/data/political-map';
  import { Loc } from '../lib/localisation';
  import { countryName, countryRaces, type CountryIndex } from '../lib/missions';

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
  let viewport = $state<HTMLElement>();
  let canvas = $state<HTMLCanvasElement>();
  // the map's top-left corner in the viewport, and pixels on screen per map pixel
  let left = $state(0), top = $state(0), scale = $state(1);
  let hovered = $state<string | null>(null);

  onMount(() => {
    loadPoliticalMap(new Set(countries.keys()), text => { status = text; })
      .then(loaded => { map = loaded; status = ''; requestAnimationFrame(fit); })
      .catch(error => { console.error(error); status = 'Could not draw the map: ' + (error instanceof Error ? error.message : String(error)); failed = true; });
    return onhidetip;
  });

  // wheel zoom has to cancel the page's own scrolling, which a passive listener can't
  $effect(() => {
    viewport?.addEventListener('wheel', onwheel, { passive: false });
    return () => viewport?.removeEventListener('wheel', onwheel);
  });

  // copy the drawn map (kept between visits) onto the page
  $effect(() => {
    if (map && canvas) {
      canvas.getContext('2d')?.drawImage(map.canvas, 0, 0);
    }
  });

  /** The smallest zoom: the whole map in view */
  const minScale = () => map && viewport ? Math.min(viewport.clientWidth / map.width, viewport.clientHeight / map.height) : 1;

  function fit() {
    if (!map || !viewport) {
      return;
    }
    scale = minScale();
    left = (viewport.clientWidth - map.width * scale) / 2;
    top = (viewport.clientHeight - map.height * scale) / 2;
  }

  /** Keep the map on screen: centred along a side where it's smaller than the viewport */
  function clamp() {
    if (!map || !viewport) {
      return;
    }
    const clampAxis = (pos: number, size: number, room: number) => size <= room ? (room - size) / 2 : Math.min(0, Math.max(room - size, pos));
    left = clampAxis(left, map.width * scale, viewport.clientWidth);
    top = clampAxis(top, map.height * scale, viewport.clientHeight);
  }

  function onwheel(event: WheelEvent) {
    if (!map || !viewport) {
      return;
    }
    event.preventDefault();
    const rect = viewport.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    const next = Math.min(8, Math.max(minScale(), scale * Math.exp(-event.deltaY * 0.0015)));
    left = x - (x - left) * next / scale;
    top = y - (y - top) * next / scale;
    scale = next;
    clamp();
  }

  /** The tag owning the land under the mouse, or null (sea, nobody's land, off the map) */
  function tagAt(event: MouseEvent) {
    if (!map || !viewport) {
      return null;
    }
    const rect = viewport.getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left - left) / scale), y = Math.floor((event.clientY - rect.top - top) / scale);
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) {
      return null;
    }
    return map.owners.get(map.pixels[y * map.width + x]) ?? null;
  }

  function tipHTML(tag: string) {
    const races = countryRaces(tag);
    const race = races ? races.races.map(entry => entry.name).join(', ') : '';
    const culture = races ? Loc.plain(Loc.raw(races.culture) || races.culture) : '';
    return `<div class="maptip"><b>${Loc.escape(countryName(tag))}</b> <span class="dim">${tag}</span></div>`
      + (race ? `<div>Race: <span class="y">${Loc.escape(race)}</span>${culture ? ` <span class="dim">(${Loc.escape(culture)})</span>` : ''}</div>` : '')
      + (countries.has(tag) ? '<div class="dim">Click to see its missions</div>' : '<div class="dim">No missions of its own</div>');
  }

  // dragging pans the map; a press that hardly moves is a click
  let drag: { x: number; y: number; left: number; top: number; moved: boolean } | null = null;

  function onpointerdown(event: PointerEvent) {
    if (event.button !== 0) {
      return;
    }
    drag = { x: event.clientX, y: event.clientY, left, top, moved: false };
    viewport?.setPointerCapture(event.pointerId);
  }

  function onpointermove(event: PointerEvent) {
    if (drag) {
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      drag.moved ||= Math.abs(dx) + Math.abs(dy) > 4;
      if (drag.moved) {
        left = drag.left + dx;
        top = drag.top + dy;
        clamp();
        hovered = null;
        onhidetip();
        return;
      }
    }
    const tag = tagAt(event);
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

  function onpointerup(event: PointerEvent) {
    const wasClick = drag && !drag.moved;
    drag = null;
    const tag = wasClick ? tagAt(event) : null;
    if (tag && countries.has(tag)) {
      onpick(tag);
    }
  }

  function onpointerleave() {
    if (!drag) {
      hovered = null;
      onhidetip();
    }
  }
</script>

<svelte:window onresize={clamp} />

<section class="main">
  <div class="header">
    <span>Countries with their own missions are coloured</span>
    <span class="dim">Scroll to zoom, drag to move.</span>
    {#if map}<button class="fit" title="Show the whole map" onclick={fit}>Whole map</button>{/if}
  </div>
  <div class="viewport" bind:this={viewport} class:pointer={hovered && countries.has(hovered)}
    {onpointerdown} {onpointermove} {onpointerup} {onpointerleave} role="img" aria-label="Political map">
    {#if map}
      <canvas bind:this={canvas} width={map.width} height={map.height} style:transform="translate({left}px, {top}px) scale({scale})"></canvas>
    {/if}
    {#if !map}
      <div class="loading" class:err={failed}>{#if !failed}<span class="spinner"></span>{/if} {status || 'Loading the map…'}</div>
    {/if}
  </div>
</section>

<style>
  .main { flex: 1; display: flex; flex-direction: column; min-width: 0; }
  .header { padding: 8px 14px; border-bottom: 1px solid var(--line); background: var(--panel); display: flex; gap: 14px; align-items: center; flex-wrap: wrap; min-height: 40px; font-size: 13px; }
  .fit { margin-left: auto; }
  .viewport { flex: 1; position: relative; overflow: hidden; background: #1f2c38; cursor: grab; touch-action: none; user-select: none; }
  .viewport.pointer { cursor: pointer; }
  .viewport:active { cursor: grabbing; }
  canvas { position: absolute; left: 0; top: 0; display: block; transform-origin: 0 0; }
  .loading { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: 8px; color: var(--dim); font-size: 13px; }
  .loading.err { color: var(--red); }
  .spinner { width: 14px; height: 14px; border: 2px solid var(--line); border-top-color: var(--gold); border-radius: 50%; animation: spin .8s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
</style>
