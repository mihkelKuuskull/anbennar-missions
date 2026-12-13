<!-- The whole window: folder bar, country list, mission tree, details panel and tooltip. -->
<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { AppFS } from './lib/fs';
  import type { Chrome } from './lib/img/sprites';
  import type { CountryIndex } from './lib/missions';
  import type { Tip } from './Tooltip.svelte';
  import { Data, loadData } from './lib/data';
  import { Describe } from './lib/describe';
  import { clearSprites, loadChrome } from './lib/img/sprites';
  import { buildCountryIndex, seriesFor, defaultOrigin, branchesFor } from './lib/missions';
  import Sidebar from './Sidebar.svelte';
  import TreeView from './TreeView.svelte';
  import Details from './Details.svelte';
  import Tooltip from './Tooltip.svelte';

  type FolderKind = 'mod' | 'vanilla';

  let modFS = $state.raw<AppFS | null>(null), vanillaFS = $state.raw<AppFS | null>(null);
  let busy = $state(false);
  let status = $state('');
  let countries = $state.raw<CountryIndex | null>(null); // null until something has loaded
  // mission frame / trigger / effect image URLs
  let chrome = $state.raw<Chrome>({ frame: null, trig: null, eff: null, placeholder: null });
  let view = $state<string | null>(null);     // the country tag being shown
  let selected = $state<string | null>(null); // the selected mission's name
  let zoom = $state(100);
  let tip = $state<Tip | null>(null);
  let restoring = $state(true);     // still looking up saved / Steam folders
  let failed = $state(false);       // the last load threw
  let foldersOpen = $state(false);  // the folder popover in the top bar
  let foldersEl = $state<HTMLElement | null>(null);
  let sidebar = $state<{ focus(): void } | null>(null);

  // Picked origin per formed nation (tag -> origin tag, or '' for none of them); remembered
  let originPicks = $state<Record<string, string>>(JSON.parse(localStorage.getItem('emv-origin') || '{}'));
  const country = $derived(view && countries ? countries.get(view) : null);
  const origin = $derived.by(() => {
    if (!country?.origins.length) {
      return null;
    }
    const picked = originPicks[view!];
    if (picked === '') {
      return null;
    }
    return country.origins.includes(picked) ? picked : defaultOrigin(country);
  });
  // Picked branch per country (tag -> Branch key; none: the tree it starts with); remembered
  let branchPicks = $state<Record<string, string>>(JSON.parse(localStorage.getItem('emv-branch') || '{}'));
  const branches = $derived(branchesFor(country, origin).branches);
  const branch = $derived(view && branches.some(entry => entry.key === branchPicks[view!]) ? branchPicks[view] : null);
  function pickBranch(key: string | null) {
    if (!view) {
      return;
    }
    if (key) {
      branchPicks[view] = key;
    }
    else {
      delete branchPicks[view];
    }
    localStorage.setItem('emv-branch', JSON.stringify(branchPicks));
    if (selected && !shown.has(selected)) {
      selected = null;
    }
  }
  const series = $derived(seriesFor(country, origin, branch));
  const shown = $derived(new Set(series.flatMap(entry => entry.missions.map(mission => mission.name))));
  // `countries` is read so a reload picks up the new mission objects
  const selectedMission = $derived.by(() => { void countries; return selected ? Data.missionIndex.get(selected) : null; });

  // ---------- folders (paths are remembered in localStorage) ----------
  const savedPaths = (): Partial<Record<FolderKind, string>> => JSON.parse(localStorage.getItem('emv-paths') || '{}');
  function setFolder(kind: FolderKind, path: string | null) {
    const fs = path ? new AppFS(path) : null;
    if (kind === 'mod') {
      modFS = fs;
    } else {
      vanillaFS = fs;
    }
    const paths = savedPaths(); paths[kind] = path || ''; localStorage.setItem('emv-paths', JSON.stringify(paths));
  }

  async function pick(kind: FolderKind) {
    const title = kind === 'mod' ? 'Pick the mod folder (contains missions and localisation)' : 'Pick your Europa Universalis IV install folder';
    const path = await AppFS.invoke<string | null>('pick_folder', { title, start: savedPaths()[kind] || null });
    if (path) {
      setFolder(kind, path);
      void load();
    }
  }

  async function restoreFolders() {
    try {
      const paths = savedPaths();
      for (const kind of ['mod', 'vanilla'] as const) {
        const path = paths[kind];
        if (path && await AppFS.invoke<boolean>('folder_exists', { path }).catch(() => false)) {
          setFolder(kind, path);
        }
      }
      // Nothing saved (or it's gone): use the Steam installs
      if (!vanillaFS) {
        const eu4 = await AppFS.invoke<string | null>('detect_eu4').catch(() => null);
        if (eu4) {
          setFolder('vanilla', eu4);
        }
      }
      if (!modFS) {
        const anbennar = await AppFS.invoke<string | null>('detect_anbennar').catch(() => null);
        if (anbennar) {
          setFolder('mod', anbennar);
        }
      }
    } catch (error) {
      console.error(error);
    } finally {
      restoring = false;
    }
    if (modFS || vanillaFS) {
      void load();
    }
  }

  async function load() {
    busy = true;
    failed = false;
    clearSprites();
    try {
      await loadData(modFS, vanillaFS, text => { status = text; });
      chrome = await loadChrome();
      const index = buildCountryIndex();
      countries = index;
      status = '';
      const last = JSON.parse(localStorage.getItem('emv-view') || 'null');
      if (last && last.type === 'country' && index.has(last.key)) {
        showCountry(last.key);
      }
      else {
        view = null;
      }
    } catch (error) {
      console.error(error);
      status = 'Error: ' + (error instanceof Error ? error.message : String(error));
      failed = true;
    }
    busy = false;
  }

  // ---------- views & selection ----------
  function showCountry(tag: string) {
    view = tag;
    localStorage.setItem('emv-view', JSON.stringify({ type: 'country', key: tag }));
    if (selected && !shown.has(selected)) {
      selected = null;
    }
  }

  function pickOrigin(originTag: string | null) {
    if (!view) {
      return;
    }
    originPicks[view] = originTag ?? '';
    localStorage.setItem('emv-origin', JSON.stringify(originPicks));
    if (selected && !shown.has(selected)) {
      selected = null;
    }
  }

  async function select(name: string, scroll = false) {
    selected = name;
    if (!scroll) {
      return;
    }
    await tick();
    document.querySelector(`.mission[data-m="${CSS.escape(name)}"]`)?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
  }

  // Follow a link to a mission: switch to a country whose tree contains it
  async function jumpToMission(name: string) {
    if (!shown.has(name)) {
      const mission = Data.missionIndex.get(name);
      if (!mission) {
        return;
      }
      // stay on this country if one of its origins has the mission, else go to one that has it
      const tag = view && mission.series.tagOrigins.has(view) ? view : mission.series.potentialTags.find(candidate => countries?.has(candidate));
      if (!tag) {
        return;
      }
      if (tag !== view) {
        showCountry(tag);
      }
      const origins = mission.series.tagOrigins.get(tag);
      if (origins && !(origin && origins.has(origin))) {
        pickOrigin([...origins][0]);
      }
      // still not there: it's in a branch, so switch to the first branch that has it
      await tick();
      if (!shown.has(name)) {
        const found = branches.find(entry => entry.series.includes(mission.series));
        if (found) {
          pickBranch(found.key);
        }
      }
    }
    void select(name, true);
  }

  function clearSelection() {
    selected = null;
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      if (foldersOpen) {
        foldersOpen = false;
      } else {
        clearSelection();
      }
    }
    if (event.key === '/' && document.activeElement?.id !== 'search') {
      event.preventDefault();
      sidebar?.focus();
    }
  }

  // A click outside the folders panel closes it.
  function onclick(event: MouseEvent) {
    if (foldersOpen && !foldersEl?.contains(event.target as Node)) {
      foldersOpen = false;
    }
  }

  function moveTip(event: MouseEvent) {
    if (tip) {
      tip.x = event.clientX;
      tip.y = event.clientY;
    }
  }

  onMount(() => {
    void restoreFolders();
    window.EMV = { Data, Describe, select, showCountry }; // for poking around in the devtools console
  });
</script>

<svelte:window {onkeydown} {onclick} />

<!-- The two folder rows, shared by the startup screen and the top-bar popover -->
{#snippet folderRows()}
  <div class="folderrow">
    <div class="folderlabel">EU4 folder</div>
    <div class="folderpath" class:set={vanillaFS} title={vanillaFS?.root ?? ''}><bdi>{vanillaFS ? vanillaFS.root : 'Not set'}</bdi></div>
    <button disabled={busy} title="Your Europa Universalis IV install folder, used for vanilla text, icons and scripted effects" onclick={() => pick('vanilla')}>Change…</button>
  </div>
  <div class="folderrow">
    <div class="folderlabel">Mod folder</div>
    <div class="folderpath" class:set={modFS} title={modFS?.root ?? ''}><bdi>{modFS ? modFS.root : 'Not set'}</bdi></div>
    <button disabled={busy} title="The mod's root folder (the one containing missions/, localisation/ …)" onclick={() => pick('mod')}>Change…</button>
  </div>
{/snippet}

{#if !countries}
<div id="startup">
  <div class="card">
    <h1>Anbennar Mission Viewer</h1>
    {@render folderRows()}
    <div class="startstatus" class:err={failed}>
      {#if busy}
        <span class="spinner"></span> {status || 'Loading…'}
      {:else if restoring}
        <span class="spinner"></span> Looking for folders…
      {:else if failed}
        {status}
      {:else}
        Pick your EU4 folder and a mod folder to begin.
      {/if}
    </div>
    {#if failed}
      <button class="primary" onclick={load}>Try again</button>
    {/if}
  </div>
</div>
{:else}

<header id="topbar">
  <div class="brand">Anbennar Mission Viewer</div>
  <div class="folders" bind:this={foldersEl}>
    <button class:open={foldersOpen} title="Show the EU4 and mod folders" onclick={() => { foldersOpen = !foldersOpen; }}>Folders ▾</button>
    {#if foldersOpen}
      <div id="folderPop">
        {@render folderRows()}
        <div class="popfoot">
          <button disabled={busy || !(modFS || vanillaFS)} title="Read the folders again (e.g. after editing the mod)" onclick={load}>Reload</button>
        </div>
      </div>
    {/if}
  </div>
  <div class="opts">
    <label title="Zoom"><input type="range" id="zoom" min="40" max="140" step="5" bind:value={zoom}></label>
  </div>
  {#if busy || failed}<div id="status" class:err={failed}>{status}</div>{/if}
</header>

<main id="layout">
  <Sidebar bind:this={sidebar} {countries} active={view} onpick={showCountry} />
  <TreeView tag={view} {series} {shown} {selected} {zoom} {chrome}
    origins={country?.origins ?? []} {origin} hasBase={!!country?.entries.some(entry => !entry.origins)} onorigin={pickOrigin}
    {branches} {branch} onbranch={pickBranch}
    onselect={name => select(name)} onclear={clearSelection}
    ontip={(html, event) => { tip = { html, x: event.clientX, y: event.clientY }; }}
    onmovetip={moveTip}
    onhidetip={() => { tip = null; }} />
  {#if selectedMission}
    <Details mission={selectedMission} onjump={jumpToMission} onclose={clearSelection} />
  {/if}
</main>

<Tooltip {tip} />
{/if}
