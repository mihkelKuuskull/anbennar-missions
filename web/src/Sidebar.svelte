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
    ? [...countries].map(([t, c]) => ({ t, n: countryName(t), c: seriesFor(c, defaultOrigin(c)).reduce((a, s) => a + s.missions.length, 0) }))
      .sort((a, b) => a.n.localeCompare(b.n))
    : []);
  const visible = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return q ? entries.filter(x => x.t.toLowerCase().includes(q) || x.n.toLowerCase().includes(q)) : entries;
  });
</script>

<aside id="sidebar">
  <input id="search" type="search" placeholder="Search countries…" autocomplete="off" bind:value={query} bind:this={input}>
  <div id="list">
    {#if !countries}
      <div class="listhead">Pick a mod folder first</div>
    {:else}
      <div class="listhead">Countries with missions ({visible.length})</div>
      {#each visible as x (x.t)}
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <div class="item" class:active={active === x.t} onclick={() => onpick(x.t)}>
          <span class="n">{x.n} <span class="dim">{x.t}</span></span><span class="c">{x.c}</span>
        </div>
      {/each}
    {/if}
  </div>
</aside>
