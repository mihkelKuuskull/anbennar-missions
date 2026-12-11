<!-- The pinned panel on the right for the selected mission. -->
<script lang="ts">
  import { Describe } from './lib/describe';
  import { hydrateIcons, iconSpriteName } from './lib/img/sprites';
  import { dependents, describeSection, missionDesc, missionTitleHTML } from './lib/missions';
  import type { Mission } from './lib/data';
  import Sprite from './Sprite.svelte';

  interface Props {
    mission: Mission;
    /** follow a link to another mission */
    onjump: (name: string) => void;
    onclose: () => void;
  }
  let { mission, onjump, onclose }: Props = $props();
  let body: HTMLElement | undefined;

  const deps = $derived(dependents(mission.name));
  const desc = $derived(missionDesc(mission));

  $effect(() => { void mission; hydrateIcons(body); });
</script>

{#snippet links(names: string[], empty: string)}
  <div class="links">
    {#each names as name}
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions, a11y_missing_attribute -->
      <a onclick={() => onjump(name)}>{@html Describe.missionTitle(name)}</a>
    {:else}
      <span class="dim">{empty}</span>
    {/each}
  </div>
{/snippet}

<aside id="details">
  <button id="closeDetails" title="Close" onclick={onclose}>×</button>
  <div id="detailsBody" bind:this={body}>
    <div class="head">
      <Sprite name={iconSpriteName(mission.icon) || iconSpriteName('mission_placeholder')} />
      <div>
        <div class="t">{@html missionTitleHTML(mission)}</div>
        <div class="meta">{mission.name} · {mission.series.name} · slot {mission.series.slot}, row {mission.position}<br>{mission.series.file?.path}</div>
      </div>
    </div>
    {#if desc}<div class="tt-desc">{@html desc}</div>{/if}
    <h3>Requirements</h3>{@html describeSection(mission.trigger, 'trigger', 'country')}
    <h3>Rewards</h3>{@html describeSection(mission.effect, 'effect', 'country')}
    <h3>Required missions</h3>{@render links(mission.required, 'None')}
    <h3>Unlocks</h3>{@render links(deps.map(dep => dep.name), 'Nothing')}
    {#if Array.isArray(mission.highlight) && mission.highlight.length}
      <h3>Highlighted provinces</h3>{@html describeSection(mission.highlight, 'trigger', 'province')}
    {/if}
  </div>
</aside>
