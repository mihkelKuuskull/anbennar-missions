<!-- The country header and its mission tree: columns of missions with arrows between them. -->
<script lang="ts">
  import { Data, type Mission, type Series } from './lib/data';
  import { iconSpriteName, type Chrome } from './lib/sprites';
  import { countryName, missionTitle, ancestors, descendants, missionTooltip, magicNeeds, SCHOOL_LEVELS } from './lib/missions';
  import { Loc } from './lib/loc';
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
    onselect: (name: string) => void;
    onclear: () => void;
    ontip: (html: string, e: MouseEvent) => void;
    onmovetip: (e: MouseEvent) => void;
    onhidetip: () => void;
  }
  let { tag, series, shown, selected, zoom, chrome, origins = [], origin = null, hasBase = false, onorigin,
    onselect, onclear, ontip, onmovetip, onhidetip }: Props = $props();

  /** A mission's cell, at its top-left corner */
  interface Item { m: Mission; x: number; y: number }
  /** An arrow from a required mission (a) to the one that needs it (b); x1 / x2 are its ends */
  interface Edge { a: Item; b: Item; from: string; to: string; port: number; x1: number; x2: number }

  const CELL_W = 114, CELL_H = 160, HEAD_H = 4, PAD = 14;

  // Like the game: one column per slot (1..highest slot used), row = mission position.
  // Series that share a slot share its column; if one would land on cells another
  // series already uses, it is moved down below them instead of overlapping.
  function layout(series: Series[]) {
    const maxSlot = Math.max(1, ...series.map(s => s.slot));
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local working data, not state
    const used = new Map<number, Set<number>>(); // slot -> occupied rows
    const items: Item[] = [];
    for (const s of series) {
      if (!s.missions.length) {
        continue;
      }
      // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local working data, not state
      const rows = used.get(s.slot) || new Set();
      used.set(s.slot, rows);
      const collides = s.missions.some(m => rows.has(m.position));
      const shift = collides ? Math.max(...rows) - Math.min(...s.missions.map(m => m.position)) + 1 : 0;
      const x = PAD + (s.slot - 1) * CELL_W + (CELL_W - 103) / 2;
      for (const m of s.missions) {
        const row = m.position + shift;
        rows.add(row);
        items.push({ m, x, y: HEAD_H + (row - 1) * CELL_H + 10 });
      }
    }
    const maxRow = Math.max(1, ...[...used.values()].flatMap(r => [...r]));
    return { items, w: PAD * 2 + maxSlot * CELL_W, h: HEAD_H + maxRow * CELL_H + 20 };
  }

  // Like the game, every arrow gets its own exit point under the source and entry point above
  // the target, spread left to right in the order of where the other end is, so arrows that
  // share a mission sit side by side instead of merging. The bend is mid-way through the gap
  // above the target.
  const MID = 51.5, PORT = 12;
  const spread = (i: number, n: number) => (i - (n - 1) / 2) * PORT;
  function routeArrows(items: Item[], byName: Map<string, Item>) {
    const list = items.flatMap(it => it.m.required.filter(r => byName.has(r))
      .map((r): Edge => ({ a: byName.get(r)!, b: it, from: r, to: it.m.name, port: 0, x1: 0, x2: 0 })));
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local working data, not state
    const outs = new Map<string, Edge[]>(), ins = new Map<string, Edge[]>();
    for (const e of list) {
      (outs.get(e.from) || outs.set(e.from, []).get(e.from)!).push(e);
      (ins.get(e.to) || ins.set(e.to, []).get(e.to)!).push(e);
    }
    // An arrow straight down its own column takes the middle port, so it stays a straight line
    // and the others fan out to its left and right instead of jogging across it.
    const ports = (es: Edge[], own: (e: Edge) => Item, other: (e: Edge) => Item) => {
      const s = es.findIndex(e => other(e).x === own(e).x);
      es.forEach((e, i) => { e.port = s < 0 ? spread(i, es.length) : (i - s) * PORT; });
    };
    for (const es of outs.values()) {
      es.sort((p, q) => p.b.x - q.b.x || p.b.y - q.b.y);
      ports(es, e => e.a, e => e.b);
      for (const e of es) {
        e.x1 = e.a.x + MID + e.port;
      }
    }
    for (const es of ins.values()) {
      es.sort((p, q) => p.a.x - q.a.x || p.a.y - q.a.y);
      ports(es, e => e.b, e => e.a);
      for (const e of es) {
        e.x2 = e.b.x + MID + e.port;
      }
    }
    // Straight down within a column: keep the line straight when one end has only this arrow
    for (const e of list) {
      if (e.a.x === e.b.x) {
        if (ins.get(e.to)!.length === 1) {
          e.x2 = e.x1;
        }
        else if (outs.get(e.from)!.length === 1) {
          e.x1 = e.x2;
        }
      }
    }
    return list.map(e => {
      const y1 = e.a.y + 123, y2 = e.b.y - 2;
      const midY = y2 - (CELL_H - 123) / 2;
      const d = Math.abs(e.x1 - e.x2) < 0.5
        ? `M${e.x1},${y1} V${y2}`
        : `M${e.x1},${y1} V${midY} H${e.x2} V${y2}`;
      return { from: e.from, to: e.to, d };
    });
  }

  const L = $derived(layout(series));
  const byName = $derived(new Map(L.items.map(it => [it.m.name, it])));
  const arrows = $derived(routeArrows(L.items, byName));
  // `series` is read so a reload (new series objects) fetches the flag again
  const flag = $derived.by(() => { void series; return Data.texture(`gfx/flags/${tag}.tga`).then(c => c ? c.toDataURL() : null); });
  const z = $derived((+zoom || 100) / 100);

  // magic schools and artificery the shown missions ask for, as header chips
  const magic = $derived(magicNeeds(series));
  const titles = (names: string[]) => names.map(n => { const m = Data.missionIndex.get(n); return '• ' + (m ? missionTitle(m) : n); }).join('\n');
  const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
  const artificeTip = $derived.by(() => {
    const { unlocks, requires } = magic.artificery;
    let t = '';
    if (unlocks.length) {
      t += 'Unlocked by:\n' + titles(unlocks);
    }
    if (requires.length) {
      t += (t ? '\n\n' : '') + 'Needed by:\n' + titles(requires);
    }
    return t;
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
  const cellOf = (e: Event) => (e.target as HTMLElement).closest<HTMLElement>('.mission');
  function hideTip() {
    tipFor = null;
    onhidetip();
  }

  function onmouseover(e: MouseEvent) {
    const el = cellOf(e);
    const it = el && byName.get(el.dataset.m ?? '');
    if (!el || !it) {
      return;
    }
    const part = ((e.target as HTMLElement).dataset.part || null) as 'trigger' | 'effect' | null;
    const key = el.dataset.m + '|' + part;
    if (tipFor === key) {
      return;
    }
    tipFor = key;
    ontip(missionTooltip(it.m, part, n => shown.has(n)), e);
  }

  function onmouseout(e: MouseEvent) {
    const to = e.relatedTarget as Element | null;
    if (to && to.closest && to.closest('.mission')) {
      return;
    }
    hideTip();
  }

  function onclick(e: MouseEvent) {
    const el = cellOf(e);
    if (el) {
      hideTip();
      onselect(el.dataset.m ?? '');
    }
  }

  function onbackgroundclick(e: MouseEvent) {
    if (!cellOf(e)) {
      onclear();
    }
  }
</script>

<section id="main">
  <div id="treeHeader">
    {#if tag}
      <span id="flag">{#await flag then u}{#if u}<img src={u} alt="" style="height: 28px">{/if}{/await}</span>
      <h2>{countryName(tag)}</h2>
      <span class="dim">{tag}</span>
      {#if magic.schools.size}
        <span class="needs">
          <span class="dim">Magic</span>
          {#each [...magic.schools] as [school, n] (school)}
            {@const lv = SCHOOL_LEVELS[n.level]}
            <span class="chip school" title="{lv ? `${lv[0]} ` : ''}{cap(school)} is needed by:&#10;{titles(n.missions)}">{cap(school)}{#if lv}<b>{@html Loc.format(`§${lv[1]}${lv[0]}§!`)}</b>{/if}</span>
          {/each}
        </span>
      {/if}
      {#if artificeTip}
        <span class="chip artifice" title={artificeTip}>Artificery</span>
      {/if}
      {#if origins.length}
        <label class="origin" title="Formed nations keep some missions of the country they were formed from">
          Formed from
          <select value={origin ?? ''} onchange={e => onorigin(e.currentTarget.value || null)}>
            {#each origins as o (o)}<option value={o}>{countryName(o)} ({o})</option>{/each}
            {#if hasBase}<option value="">Another country</option>{/if}
          </select>
        </label>
      {/if}
    {/if}
  </div>
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div id="treeScroll" onclick={onbackgroundclick}>
    {#if !tag}
      <div id="welcome">
        <h1>EU4 Mission Tree Viewer</h1>
        <ol>
          <li>EU4 and Anbennar are found automatically through Steam (and the Paradox launcher's mod list). If not, open <b>Folders ▾</b> at the top and change the EU4 folder to your game install (e.g. <code>Steam/steamapps/common/Europa Universalis IV</code>).</li>
          <li>To view another mod, change the mod folder under <b>Folders ▾</b> to the mod's root folder (the one containing <code>missions</code>).</li>
          <li>Pick a country on the left.</li>
        </ol>
        <p>Hover a mission to read its requirements and rewards in plain English. Click it to pin the details on the right. Folders are remembered for next time.</p>
      </div>
    {:else}
      <div id="tree" style:width="{L.w}px" style:height="{L.h}px" style:transform="scale({z})"
        style:margin-right="{L.w * (z - 1)}px" style:margin-bottom="{L.h * (z - 1)}px">
        <svg id="arrows" width={L.w} height={L.h}>
          <defs>
            <marker id="ah" markerUnits="userSpaceOnUse" markerWidth="12" markerHeight="10" refX="9" refY="5" orient="auto">
              <path d="M0,0 L10,5 L0,10 z" fill="context-stroke" stroke="#0009" stroke-width="1" />
            </marker>
          </defs>
          {#each arrows as a}<path d={a.d} class="edge {arrowClass(a) ?? ''}" />{/each}
          {#each arrows as a}<path marker-end="url(#ah)" d={a.d} class={arrowClass(a)} />{/each}
        </svg>
        <!-- svelte-ignore a11y_mouse_events_have_key_events, a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <div id="cells" {onmouseover} {onmouseout} {onclick} onmousemove={e => onmovetip(e)}>
          {#each L.items as it}
            {@const m = it.m}
            {@const ext = m.required.filter(r => !byName.has(r)).length}
            <div class="mission" data-m={m.name} style:left="{it.x}px" style:top="{it.y}px"
              class:noframe={!chrome.frame} class:selected={m.name === selected} class:anc={anc.has(m.name)} class:desc={des.has(m.name)}
              class:faded={selected && m.name !== selected && !anc.has(m.name) && !des.has(m.name)}>
              <Sprite class="icon" name={iconSpriteName(m.icon) || chrome.placeholder} />
              {#if chrome.frame}<img class="frame" src={chrome.frame} alt="">{/if}
              <img class="trig" src={chrome.trig} alt="" data-part="trigger" style:visibility={chrome.trig ? null : 'hidden'}>
              <img class="eff" src={chrome.eff} alt="" data-part="effect" style:visibility={chrome.eff ? null : 'hidden'}>
              <div class="title">{missionTitle(m)}</div>
              {#if ext}<span class="ext" title="Requires {ext} mission(s) shown elsewhere">+{ext}</span>{/if}
            </div>
          {/each}
        </div>
      </div>
    {/if}
  </div>
</section>
