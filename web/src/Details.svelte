<!-- The pinned panel on the right for the selected mission. -->
<script lang="ts">
  import { Describe } from './lib/describe';
  import { hydrateIcons, iconSpriteName } from './lib/sprites';
  import { dependents, describeSection, missionDesc, missionTitleHTML } from './lib/missions';
  import type { Mission } from './lib/data';
  import Sprite from './Sprite.svelte';

  interface Props {
    mission: Mission;
    /** follow a link to another mission */
    onjump: (name: string) => void;
    onclose: () => void;
  }
  let { mission: m, onjump, onclose }: Props = $props();
  let body: HTMLElement | undefined;

  const deps = $derived(dependents(m.name));
  const desc = $derived(missionDesc(m));

  $effect(() => { void m; hydrateIcons(body); });
</script>

{#snippet links(names: string[], empty: string)}
  <div class="links">
    {#each names as n}
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions, a11y_missing_attribute -->
      <a onclick={() => onjump(n)}>{@html Describe.missionTitle(n)}</a>
    {:else}
      <span class="dim">{empty}</span>
    {/each}
  </div>
{/snippet}

<aside id="details">
  <button id="closeDetails" title="Close" onclick={onclose}>×</button>
  <div id="detailsBody" bind:this={body}>
    <div class="head">
      <Sprite name={iconSpriteName(m.icon) || iconSpriteName('mission_placeholder')} />
      <div>
        <div class="t">{@html missionTitleHTML(m)}</div>
        <div class="meta">{m.name} · {m.series.name} · slot {m.series.slot}, row {m.position}<br>{m.series.file?.path}</div>
      </div>
    </div>
    {#if desc}<div class="tt-desc">{@html desc}</div>{/if}
    <h3>Requirements</h3>{@html describeSection(m.trigger, 'trigger', 'country')}
    <h3>Rewards</h3>{@html describeSection(m.effect, 'effect', 'country')}
    <h3>Required missions</h3>{@render links(m.required, 'None')}
    <h3>Unlocks</h3>{@render links(deps.map(x => x.name), 'Nothing')}
    {#if Array.isArray(m.highlight) && m.highlight.length}
      <h3>Highlighted provinces</h3>{@html describeSection(m.highlight, 'trigger', 'province')}
    {/if}
  </div>
</aside>
