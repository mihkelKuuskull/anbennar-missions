<!-- The pinned panel on the right for the selected mission. -->
<script lang="ts">
  import { hydrateIcons, iconSpriteName } from '../lib/img/sprites';
  import { describeSection, missionDesc, missionTitleHTML } from '../lib/missions';
  import type { Mission } from '../lib/data';
  import EventWindow from './EventWindow.svelte';
  import Sprite from './Sprite.svelte';

  interface Props {
    mission: Mission;
    onclose: () => void;
  }
  let { mission, onclose }: Props = $props();
  let body: HTMLElement | undefined;

  const desc = $derived(missionDesc(mission));
  // the event opened from a "Trigger the event …" line, or null
  let eventId = $state<string | null>(null);

  function onclick(event: MouseEvent) {
    const link = (event.target as HTMLElement).closest<HTMLElement>('[data-event]');
    if (link?.dataset.event) {
      eventId = link.dataset.event;
    }
  }

  $effect(() => { void mission; hydrateIcons(body); });
</script>

<aside class="details">
  <button class="close" title="Close" onclick={onclose}>×</button>
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div bind:this={body} {onclick}>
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
  </div>
</aside>

{#if eventId}
  <EventWindow id={eventId} onclose={() => { eventId = null; }} />
{/if}

<style>
  .details { width: 440px; min-width: 300px; background: var(--panel); border-left: 1px solid var(--line); overflow: auto; position: relative; padding: 14px 16px 40px; }
  .close { position: absolute; right: 8px; top: 8px; padding: 0 8px; font-size: 18px; }
  .head { display: flex; gap: 12px; align-items: center; margin-bottom: 8px; padding-right: 30px; }
  /* the icon is drawn by <Sprite>, so it's outside this component's scope */
  .head :global(img) { width: 59px; height: 63px; flex-shrink: 0; }
  .t { font-size: 17px; color: var(--gold); font-weight: 700; }
  .meta { color: var(--dim); font-size: 12px; }
  .details :global(.ev-link) { cursor: pointer; text-decoration: underline dotted; }
  .details :global(.ev-link:hover) { text-decoration-style: solid; }
  h3 { color: var(--gold); font-size: 14px; margin: 14px 0 4px; border-bottom: 1px solid var(--line); padding-bottom: 3px; }
</style>
