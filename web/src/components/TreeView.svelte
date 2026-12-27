<!-- The country header and its mission tree: columns of missions with arrows between them. -->
<script lang="ts">
  import { tick } from 'svelte';
  import { Data, type Mission, type Series } from '../lib/data';
  import { texture } from '../lib/img/textures';
  import { iconSpriteName, raceFrame, RACE_ICON, type Chrome } from '../lib/img/sprites';
  import { countryName, missionTitle, ancestors, descendants, missionTooltip, magicNeeds, SCHOOL_LEVELS, countryRaces, seriesRows, type Branch } from '../lib/missions';
  import { Loc } from '../lib/localisation';
  import { missionProvinces } from '../lib/mission-provinces';
  import MissionMap from './MissionMap.svelte';
  import Sprite from './Sprite.svelte';

  interface Props {
    /** the country shown, or null for the welcome page */
    tag: string | null;
    series: Series[];
    /** names of the missions in the tree */
    shown: Set<string>;
    selected: string | null;
    /** percent */
    zoom: number;
    chrome: Chrome;
    /** the tags this country can have been formed from, and the one picked */
    origins?: string[];
    origin?: string | null;
    /** whether it has series that don't depend on the origin */
    hasBase?: boolean;
    onorigin: (origin: string | null) => void;
    /** the ways the tree can turn out later (beside the one it starts with), and the one picked */
    branches?: Branch[];
    branch?: string | null;
    onbranch: (key: string | null) => void;
    onselect: (name: string) => void;
    onclear: () => void;
    ontip: (html: string, event: MouseEvent) => void;
    onmovetip: (event: MouseEvent) => void;
    onhidetip: () => void;
  }
  let { tag, series, shown, selected, zoom, chrome, origins = [], origin = null, hasBase = false, onorigin,
    branches = [], branch = null, onbranch, onselect, onclear, ontip, onmovetip, onhidetip }: Props = $props();

  /** A mission's cell, at its top-left corner */
  interface Item { mission: Mission; x: number; y: number }
  /** An arrow from a required mission (source) to the one that needs it (target); x1 / x2 are its ends */
  interface Edge { source: Item; target: Item; from: string; to: string; port: number; x1: number; x2: number }

  const CELL_W = 114, CELL_H = 160, HEAD_H = 4, PAD = 14, UP_TOP = 22;

  // Like the game: one column per slot (1..highest slot used), row = mission position.
  // Series that share a slot share its column; if one would land on cells another
  // series already uses, it is moved down below them instead of overlapping.
  function layout(series: Series[]) {
    const maxSlot = Math.max(1, ...series.map(entry => entry.slot));
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local working data, not state
    const used = new Map<number, Set<number>>(); // slot -> occupied rows
    const items: Item[] = [];
    for (const entry of series) {
      if (!entry.missions.length) {
        continue;
      }
      // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local working data, not state
      const rows = used.get(entry.slot) || new Set();
      used.set(entry.slot, rows);
      const placed = seriesRows(entry);
      const collides = placed.some(({ row }) => rows.has(row));
      const shift = collides ? Math.max(...rows) - placed[0].row + 1 : 0;
      const x = PAD + (entry.slot - 1) * CELL_W + (CELL_W - 103) / 2;
      for (const { mission, row: own } of placed) {
        const row = own + shift;
        rows.add(row);
        items.push({ mission, x, y: HEAD_H + (row - 1) * CELL_H + 10 });
      }
    }
    const maxRow = Math.max(1, ...[...used.values()].flatMap(rowSet => [...rowSet]));
    // An arrow that runs back up into the first row turns above it: make room for that
    const y0 = HEAD_H + 10;
    const at = new Map(items.map(it => [it.mission.name, it]));
    const top = items.some(it => it.y === y0 && it.mission.required.some(name => at.has(name) && at.get(name)!.y >= it.y)) ? UP_TOP : 0;
    for (const it of items) {
      it.y += top;
    }
    return { items, width: PAD * 2 + maxSlot * CELL_W, height: HEAD_H + top + maxRow * CELL_H + 20 };
  }

  // Like the game, an arrow leaves and enters a mission by the side its other end is on: the
  // middle for one in the same column, left of it for one in a column to the left, right of it
  // for one to the right - even when it's the mission's only arrow. Entry points sit further out
  // than exit points, so an arrow coming in from the side never runs along one going out from the
  // mission next to it. Arrows on the same side share the point, like the game, so they run
  // together and split where they turn off. The bend is mid-way
  // through the gap above the target.
  const MID = 51.5, PORT = 12, OUT_SIDE = 15, IN_SIDE = 26;
  const spread = (index: number, count: number) => (index - (count - 1) / 2) * PORT;
  function routeArrows(items: Item[], byName: Map<string, Item>) {
    const list = items.flatMap(it => it.mission.required.filter(name => byName.has(name))
      .map((name): Edge => ({ source: byName.get(name)!, target: it, from: name, to: it.mission.name, port: 0, x1: 0, x2: 0 })));
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local working data, not state
    const outs = new Map<string, Edge[]>(), ins = new Map<string, Edge[]>();
    for (const edge of list) {
      (outs.get(edge.from) || outs.set(edge.from, []).get(edge.from)!).push(edge);
      (ins.get(edge.to) || ins.set(edge.to, []).get(edge.to)!).push(edge);
    }
    // `es` is sorted left to right by the other end
    const ports = (es: Edge[], own: (edge: Edge) => Item, other: (edge: Edge) => Item, side: number) => {
      const left = es.filter(edge => other(edge).x < own(edge).x);
      const straight = es.filter(edge => other(edge).x === own(edge).x);
      const right = es.filter(edge => other(edge).x > own(edge).x);
      straight.forEach((edge, i) => { edge.port = spread(i, straight.length); });
      left.forEach(edge => { edge.port = -side; });
      right.forEach(edge => { edge.port = side; });
    };
    for (const es of outs.values()) {
      es.sort((left, right) => left.target.x - right.target.x || left.target.y - right.target.y);
      ports(es, edge => edge.source, edge => edge.target, OUT_SIDE);
      for (const edge of es) {
        edge.x1 = edge.source.x + MID + edge.port;
      }
    }
    for (const es of ins.values()) {
      es.sort((left, right) => left.source.x - right.source.x || left.source.y - right.source.y);
      ports(es, edge => edge.target, edge => edge.source, IN_SIDE);
      for (const edge of es) {
        edge.x2 = edge.target.x + MID + edge.port;
      }
    }
    // Straight down within a column: keep the line straight when one end has only this arrow
    for (const edge of list) {
      if (edge.source.x === edge.target.x) {
        if (ins.get(edge.to)!.length === 1) {
          edge.x2 = edge.x1;
        }
        else if (outs.get(edge.from)!.length === 1) {
          edge.x1 = edge.x2;
        }
      }
    }
    // An arrow pointing back up, or one whose drop down the source's column would pass behind
    // other missions, steps out into the gutter beside the column (on the target's side) instead.
    // A run straight down a column may take either side; runs sharing a gutter get their own lanes.
    const blocked = (edge: Edge) => edge.target.y <= edge.source.y
      || items.some(it => it.x === edge.source.x && it.y > edge.source.y && it.y < edge.target.y);
    const GUT = (CELL_W - 103) / 2;
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local working data, not state
    const gutters = new Map<number, [number, number][]>();
    const free = (gx: number, lo: number, hi: number) => !(gutters.get(gx) || []).some(([laneLo, laneHi]) => laneLo < hi && lo < laneHi);
    // The run across the gap above the target: arrows whose runs overlap there, and that share
    // neither their start nor their end, would read as one line - e.g. two that cross, one heading
    // left and one right. Each such arrow gets its own height in the gap.
    const LANES = [0, -10, 8];
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local working data, not state
    const runs = new Map<number, { lo: number; hi: number; x1: number; x2: number; lane: number }[]>();
    function laneY(edge: Edge, midY: number, fromX: number) {
      const lo = Math.min(fromX, edge.x2), hi = Math.max(fromX, edge.x2);
      if (hi - lo < 0.5) {
        return midY;
      }
      const taken = runs.get(midY) || runs.set(midY, []).get(midY)!;
      const clash = (lane: number) => taken.some(run => run.lane === lane && run.lo < hi - 1 && lo < run.hi - 1
        && Math.abs(run.x1 - edge.x1) > 0.5 && Math.abs(run.x2 - edge.x2) > 0.5);
      const lane = LANES.find(offset => !clash(offset)) ?? 0;
      taken.push({ lo, hi, x1: edge.x1, x2: edge.x2, lane });
      return midY + lane;
    }
    return list.map(edge => {
      const y1 = edge.source.y + 123, y2 = edge.target.y - 2;
      const gapY = y2 - (CELL_H - 123) / 2;
      let path;
      if (blocked(edge)) {
        const left = edge.source.x - GUT, right = edge.source.x + 103 + GUT;
        const sides = edge.target.x < edge.source.x ? [left] : edge.target.x > edge.source.x ? [right] : [right, left];
        const lo = Math.min(y1 + 8, gapY), hi = Math.max(y1 + 8, gapY);
        let gx = sides.find(side => free(side, lo, hi)) ?? sides[0];
        const lanes = (gutters.get(gx) || gutters.set(gx, []).get(gx)!);
        // still taken: shift into the free half of the gutter, a line's width over
        if (!free(gx, lo, hi)) {
          gx += gx === left ? -3.5 : 3.5;
        }
        lanes.push([lo, hi]);
        const midY = laneY(edge, gapY, gx);
        path = `M${edge.x1},${y1} V${y1 + 8} H${gx} V${midY} H${edge.x2} V${y2}`;
      }
      else {
        path = Math.abs(edge.x1 - edge.x2) < 0.5
          ? `M${edge.x1},${y1} V${y2}`
          : `M${edge.x1},${y1} V${laneY(edge, gapY, edge.x1)} H${edge.x2} V${y2}`;
      }
      return { from: edge.from, to: edge.to, path };
    });
  }

  const picked = $derived(branches.find(entry => entry.key === branch));
  const tree = $derived(layout(series));
  const byName = $derived(new Map(tree.items.map(it => [it.mission.name, it])));
  const arrows = $derived(routeArrows(tree.items, byName));
  // `series` is read so a reload (new series objects) fetches the flag again
  const flag = $derived.by(() => { void series; return texture(`gfx/flags/${tag}.tga`).then(canvas => canvas ? canvas.toDataURL() : null); });
  const scale = $derived((+zoom || 100) / 100);

  // the country's race(s) at the start, from its primary culture (Anbennar); `series` is read so a reload recomputes it
  const races = $derived.by(() => { void series; return tag ? countryRaces(tag) : null; });
  const locName = (key: string) => Loc.plain(Loc.raw(key) || key);

  // magic schools and artificery the shown missions ask for, as header chips
  const magic = $derived(magicNeeds(series));
  const titles = (names: string[]) => names.map(name => { const mission = Data.missionIndex.get(name); return '• ' + (mission ? missionTitle(mission) : name); }).join('\n');
  // the missions top row first, for the conquest map, and whether any of them wants provinces taken
  const inOrder = $derived([...tree.items].sort((left, right) => left.y - right.y || left.x - right.x).map(it => it.mission));
  const hasMap = $derived(!!tag && inOrder.some(mission => missionProvinces(mission, tag)));
  let mapOpen = $state(false);
  let scroller = $state<HTMLElement>();

  /** A mission picked on the map: select it and bring it into view */
  async function onmappick(name: string) {
    mapOpen = false;
    onselect(name);
    await tick(); // the Details panel opening narrows the tree
    scroller?.querySelector(`.mission[data-m="${CSS.escape(name)}"]`)?.scrollIntoView({ block: 'center', inline: 'center' });
  }

  const cap = (text: string) => text[0].toUpperCase() + text.slice(1);
  const artificeTip = $derived.by(() => {
    const { unlocks, requires } = magic.artificery;
    let tip = '';
    if (unlocks.length) {
      tip += 'Unlocked by:\n' + titles(unlocks);
    }
    if (requires.length) {
      tip += (tip ? '\n\n' : '') + 'Needed by:\n' + titles(requires);
    }
    return tip;
  });

  // highlighting: what the selected mission needs (anc) and what it unlocks (des)
  const anc = $derived(selected ? ancestors(selected) : new Set<string>());
  const des = $derived(selected ? descendants(selected) : new Set<string>());
  function arrowClass({ from, to }: { from: string; to: string }) {
    if (!selected) {
      return undefined;
    }
    if ((to === selected || anc.has(to)) && anc.has(from)) {
      return 'hl-up';
    }
    if ((from === selected || des.has(from)) && des.has(to)) {
      return 'hl-down';
    }
    return 'dim';
  }

  // ---------- tooltips (one listener for the whole tree) ----------
  let tipFor: string | null = null;
  // the mission cell an event happened in, and its mission's name
  const cellOf = (event: Event) => (event.target as HTMLElement).closest<HTMLElement>('.mission');
  function hideTip() {
    tipFor = null;
    onhidetip();
  }

  function onmouseover(event: MouseEvent) {
    const el = cellOf(event);
    const it = el && byName.get(el.dataset.m ?? '');
    if (!el || !it) {
      return;
    }
    const part = ((event.target as HTMLElement).dataset.part || null) as 'trigger' | 'effect' | null;
    const key = el.dataset.m + '|' + part;
    if (tipFor === key) {
      return;
    }
    tipFor = key;
    ontip(missionTooltip(it.mission, part, name => shown.has(name)), event);
  }

  function onmouseout(event: MouseEvent) {
    const to = event.relatedTarget as Element | null;
    if (to && to.closest && to.closest('.mission')) {
      return;
    }
    hideTip();
  }

  function onclick(event: MouseEvent) {
    const el = cellOf(event);
    if (el) {
      hideTip();
      onselect(el.dataset.m ?? '');
    }
  }

  function onbackgroundclick(event: MouseEvent) {
    if (!cellOf(event)) {
      onclear();
    }
  }
</script>

<section class="main">
  <div class="header">
    {#if tag}
      <span>{#await flag then url}{#if url}<img src={url} alt="" style="height: 28px">{/if}{/await}</span>
      <h2>{countryName(tag)}</h2>
      <span class="dim">{tag}</span>
      {#if hasMap}
        <button title="Show the provinces these missions want you to take on the map" onclick={() => { mapOpen = true; }}>Conquest map</button>
      {/if}
      {#if races}
        <span class="needs" title="Primary culture at the start: {locName(races.culture)}{races.group ? ` (${locName(races.group)})` : ''}">
          {#each races.races as race (race.key)}
            {@const frame = raceFrame(race.key)}
            <span class="chip race">{#if frame !== undefined}<Sprite class="race-icon" name={RACE_ICON} {frame} />{/if}{race.name}</span>
          {/each}
        </span>
      {/if}
      {#if magic.schools.size}
        <span class="needs">
          <span class="dim">Magic</span>
          {#each [...magic.schools] as [school, need] (school)}
            {@const lv = SCHOOL_LEVELS[need.level]}
            <span class="chip school" title="{lv ? `${lv[0]} ` : ''}{cap(school)} is needed by:&#10;{titles(need.missions)}">{cap(school)}{#if lv}<b>{@html Loc.format(`§${lv[1]}${lv[0]}§!`)}</b>{/if}</span>
          {/each}
        </span>
      {/if}
      {#if artificeTip}
        <span class="chip artifice" title={artificeTip}>Artificery</span>
      {/if}
      {#if branches.length}
        <label class="branches" title="Like the game, the tree shows the missions the country starts with. Some are replaced later, after an event or a choice: pick which way it went.">
          Branch
          <select value={branch ?? ''} title={picked ? `${picked.label}\n\n${picked.conditions.join('\n')}` : null} onchange={event => onbranch(event.currentTarget.value || null)}>
            <option value="">At the start</option>
            {#each branches as entry (entry.key)}<option value={entry.key} title={entry.conditions.join('\n')}>{entry.label}</option>{/each}
          </select>
        </label>
      {/if}
      {#if origins.length}
        <label class="origin" title="Formed nations keep some missions of the country they were formed from">
          Formed from
          <select value={origin ?? ''} onchange={event => onorigin(event.currentTarget.value || null)}>
            {#each origins as originTag (originTag)}<option value={originTag}>{countryName(originTag)} ({originTag})</option>{/each}
            {#if hasBase}<option value="">Another country</option>{/if}
          </select>
        </label>
      {/if}
    {/if}
  </div>
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="scroll" bind:this={scroller} onclick={onbackgroundclick}>
    {#if !tag}
      <div class="welcome">
        <h1>Anbennar Mission Viewer</h1>
        <ol>
          <li>EU4 and Anbennar are found automatically through Steam (and the Paradox launcher's mod list). If not, open <b>Folders ▾</b> at the top and change the EU4 folder to your game install (e.g. <code>Steam/steamapps/common/Europa Universalis IV</code>).</li>
          <li>To view another mod, change the mod folder under <b>Folders ▾</b> to the mod's root folder (the one containing <code>missions</code>).</li>
          <li>Pick a country on the left.</li>
        </ol>
        <p>Hover a mission to read its requirements and rewards in plain English. Click it to pin the details on the right. Folders are remembered for next time.</p>
      </div>
    {:else}
      <div class="tree" style:width="{tree.width}px" style:height="{tree.height}px" style:transform="scale({scale})"
        style:margin-right="{tree.width * (scale - 1)}px" style:margin-bottom="{tree.height * (scale - 1)}px">
        <svg class="arrows" width={tree.width} height={tree.height}>
          <defs>
            <marker id="ah" markerUnits="userSpaceOnUse" markerWidth="12" markerHeight="10" refX="9" refY="5" orient="auto">
              <path d="M0,0 L10,5 L0,10 z" fill="context-stroke" stroke="#0009" stroke-width="1" />
            </marker>
          </defs>
          {#each arrows as arrow}<path d={arrow.path} class="edge {arrowClass(arrow) ?? ''}" />{/each}
          {#each arrows as arrow}<path marker-end="url(#ah)" d={arrow.path} class={arrowClass(arrow)} />{/each}
        </svg>
        <!-- svelte-ignore a11y_mouse_events_have_key_events, a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <div {onmouseover} {onmouseout} {onclick} onmousemove={event => onmovetip(event)}>
          {#each tree.items as it}
            {@const mission = it.mission}
            {@const ext = mission.required.filter(name => !byName.has(name)).length}
            <div class="mission" data-m={mission.name} style:left="{it.x}px" style:top="{it.y}px"
              class:noframe={!chrome.frame} class:selected={mission.name === selected} class:anc={anc.has(mission.name)} class:desc={des.has(mission.name)}
              class:faded={selected && mission.name !== selected && !anc.has(mission.name) && !des.has(mission.name)}>
              <Sprite class="icon" name={iconSpriteName(mission.icon) || chrome.placeholder} />
              {#if chrome.frame}<img class="frame" src={chrome.frame} alt="">{/if}
              <img class="trig" src={chrome.trig} alt="" data-part="trigger" style:visibility={chrome.trig ? null : 'hidden'}>
              <img class="eff" src={chrome.eff} alt="" data-part="effect" style:visibility={chrome.eff ? null : 'hidden'}>
              <div class="title">{missionTitle(mission)}</div>
              {#if ext}<span class="ext" title="Requires {ext} mission(s) shown elsewhere">+{ext}</span>{/if}
            </div>
          {/each}
        </div>
      </div>
    {/if}
  </div>
</section>

{#if mapOpen && tag}
  <MissionMap {tag} {origin} missions={inOrder} onpick={onmappick} onclose={() => { mapOpen = false; }} />
{/if}

<style>
  .main { flex: 1; display: flex; flex-direction: column; min-width: 0; }
  .header { padding: 8px 14px; border-bottom: 1px solid var(--line); background: var(--panel); display: flex; gap: 14px; align-items: center; flex-wrap: wrap; min-height: 40px; }
  .header h2 { margin: 0; font-size: 16px; color: var(--gold); }
  .header select { background: #0005; color: var(--text); border: 1px solid var(--line); padding: 3px; border-radius: 4px; }
  .needs { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; font-size: 13px; }
  .chip { padding: 1px 7px; border-radius: 10px; font-size: 12px; border: 1px solid var(--line); background: #0005; cursor: default; white-space: nowrap; }
  .chip b { margin-left: 4px; color: var(--gold); }
  .chip.school { border-color: #5b4b8a; color: #cdbdf5; }
  .chip.race { border-color: #3f7a5a; color: #a8e0bf; display: inline-flex; align-items: center; gap: 4px; padding: 3px 9px 3px 5px; }
  .chip :global(.race-icon) { width: 20px; height: 20px; }
  .chip.artifice { border-color: #8a6a3a; color: #f0c88a; }
  .origin { display: flex; align-items: center; gap: 6px; margin-left: auto; color: var(--dim); font-size: 13px; }
  .branches { display: flex; align-items: center; gap: 6px; margin-left: auto; color: var(--dim); font-size: 13px; }
  .branches select { max-width: 260px; text-overflow: ellipsis; }
  .branches + .origin { margin-left: 0; }
  .scroll { flex: 1; overflow: auto; position: relative;
    background: radial-gradient(ellipse at top, #36424c 0%, #252d35 55%, #1b2128 100%); }
  .welcome { max-width: 640px; margin: 60px auto; padding: 24px 30px; background: #0004; border: 1px solid var(--line); border-radius: 8px; }
  .welcome h1 { color: var(--gold); margin-top: 0; }
  .welcome li { margin: 6px 0; }

  .tree { position: relative; transform-origin: 0 0; }
  .arrows { position: absolute; left: 0; top: 0; pointer-events: none; overflow: visible; }
  /* each arrow is drawn twice: a dark outline (.edge) under the bronze line, like the game */
  .arrows path { fill: none; stroke: #b48d55; stroke-width: 3; stroke-linejoin: round; }
  .arrows path.edge { stroke: #0009; stroke-width: 5.5; }
  .arrows path.hl-up:not(.edge) { stroke: #ffcc44; }
  .arrows path.hl-down:not(.edge) { stroke: #6ad16a; }
  .arrows path.dim { opacity: .2; }

  .mission { position: absolute; width: 103px; height: 123px; cursor: pointer; transition: filter .12s, transform .12s; }
  /* the icon is drawn by <Sprite>, so it's outside this component's scope */
  .mission :global(.icon) { position: absolute; left: 22px; top: 20px; width: 59px; height: 63px; }
  .frame { position: absolute; left: 0; top: 0; width: 103px; height: 123px; }
  .trig { position: absolute; left: 0; top: 7px; width: 33px; height: 33px; }
  .eff { position: absolute; left: 70px; top: 7px; width: 33px; height: 33px; }
  .title { position: absolute; left: 4px; top: 84px; width: 96px; height: 38px; display: flex; align-items: center; justify-content: center;
    text-align: center; font: 600 11.5px/1.1 "Palatino Linotype", "Book Antiqua", Georgia, serif; color: #fff; text-shadow: 0 1px 2px #000, 0 0 3px #000; overflow: hidden; }
  .mission.noframe { background: linear-gradient(#3a3020, #241d13); border: 2px solid #7a6235; border-radius: 6px; }
  .mission:hover { filter: brightness(1.2); transform: scale(1.04); z-index: 3; }
  .mission.selected { filter: drop-shadow(0 0 6px #ffd24a) drop-shadow(0 0 3px #ffd24a); z-index: 2; }
  .mission.anc { filter: drop-shadow(0 0 5px #ffcc44); }
  .mission.desc { filter: drop-shadow(0 0 5px #5fd75f); }
  .mission.faded { opacity: .35; }
  .ext { position: absolute; right: -6px; bottom: 18px; background: #6b3a12; color: #ffd; font-size: 10px; border-radius: 8px; padding: 0 5px; border: 1px solid #c08040; }
</style>
