<!-- Country list with search. -->
<script lang="ts">
  import { countryName, seriesFor, defaultOrigin, type CountryIndex } from '../lib/missions';

  interface Props {
    countries: CountryIndex | null;
    /** the tag being shown */
    active: string | null;
    onpick: (tag: string) => void;
    /** the shown country was clicked again: back to the map */
    onclear: () => void;
  }
  let { countries, active, onpick, onclear }: Props = $props();
  let query = $state('');
  let input: HTMLInputElement;

  export function focus() {
    input.focus();
  }

  const entries = $derived(countries
    ? [...countries].map(([tag, country]) => ({ tag, name: countryName(tag), count: seriesFor(country, defaultOrigin(country)).reduce((sum, entry) => sum + entry.missions.length, 0) }))
      .sort((left, right) => left.name.localeCompare(right.name))
    : []);
  const visible = $derived.by(() => {
    const search = query.trim().toLowerCase();
    return search ? entries.filter(entry => entry.tag.toLowerCase().includes(search) || entry.name.toLowerCase().includes(search)) : entries;
  });
</script>

<aside class="sidebar">
  <input id="search" class="search" type="search" placeholder="Search countries…" autocomplete="off" bind:value={query} bind:this={input}>
  <div class="list">
    {#if !countries}
      <div class="listhead">Pick a mod folder first</div>
    {:else}
      <div class="listhead">Countries with missions ({visible.length})</div>
      {#each visible as entry (entry.tag)}
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <div class="item" class:active={active === entry.tag} title={active === entry.tag ? 'Click again to go back to the map' : null}
          onclick={() => active === entry.tag ? onclear() : onpick(entry.tag)}>
          <span class="n">{entry.name} <span class="dim">{entry.tag}</span></span><span class="c">{entry.count}</span>
        </div>
      {/each}
    {/if}
  </div>
</aside>

<style>
  .sidebar { width: 290px; min-width: 220px; display: flex; flex-direction: column; background: var(--panel); border-right: 1px solid var(--line); }
  .search { margin: 8px; padding: 6px 8px; background: #0005; border: 1px solid var(--line); color: var(--text); border-radius: 4px; font: inherit; }
  .list { overflow: auto; flex: 1; padding-bottom: 20px; }
  .listhead { padding: 8px 12px 4px; color: var(--gold); font-size: 12px; text-transform: uppercase; letter-spacing: .5px; }
  .item { padding: 5px 12px; cursor: pointer; display: flex; justify-content: space-between; gap: 8px; border-left: 3px solid transparent; }
  .item:hover { background: var(--panel2); }
  .item.active { background: #2e2619; border-left-color: var(--accent); }
  .n { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .c { color: var(--dim); font-size: 12px; flex-shrink: 0; }
</style>
