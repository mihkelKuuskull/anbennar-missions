<!-- Country list with search. -->
<script lang="ts">
  import { countryName, seriesFor, defaultOrigin, type CountryIndex } from './lib/missions';

  interface Props {
    countries: CountryIndex | null;
    /** the tag being shown */
    active: string | null;
    onpick: (tag: string) => void;
  }
  let { countries, active, onpick }: Props = $props();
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

<aside id="sidebar">
  <input id="search" type="search" placeholder="Search countries…" autocomplete="off" bind:value={query} bind:this={input}>
  <div id="list">
    {#if !countries}
      <div class="listhead">Pick a mod folder first</div>
    {:else}
      <div class="listhead">Countries with missions ({visible.length})</div>
      {#each visible as entry (entry.tag)}
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <div class="item" class:active={active === entry.tag} onclick={() => onpick(entry.tag)}>
          <span class="n">{entry.name} <span class="dim">{entry.tag}</span></span><span class="c">{entry.count}</span>
        </div>
      {/each}
    {/if}
  </div>
</aside>
