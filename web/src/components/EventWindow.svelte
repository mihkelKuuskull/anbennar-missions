<!-- An event as the game shows it (picture, text, option buttons). Like in the game, hovering an option
     shows what it does. Clicking one opens the event it fires (the first its tooltip names), or else closes
     the window. Events named in the window can be clicked too; they open here, with a Back button. -->
<script lang="ts">
  import { loadEventDetail, type EventChoice, type EventDetail, type EventOption } from '../lib/data/event-detail';
  import { Loc } from '../lib/localisation';
  import { Describe } from '../lib/describe';
  import { hydrateIcons, iconSpriteName } from '../lib/img/sprites';
  import Sprite from './Sprite.svelte';
  import Tooltip, { type Tip } from './Tooltip.svelte';

  interface Props {
    id: string;
    onclose: () => void;
    /** a place named in the event was clicked: its data-place value and the name shown */
    onplace?: (ref: string, name: string) => void;
    /** another window is open over this one, so Escape is that one's */
    covered?: boolean;
  }
  let { id, onclose, onplace, covered = false }: Props = $props();

  // the events opened in this window, the shown one last
  let stack = $derived([id]);
  const current = $derived(stack[stack.length - 1] ?? id);
  const detail = $derived(loadEventDetail(current));
  let tip = $state<Tip | null>(null);

  let body = $state<HTMLElement>();
  $effect(() => {
    void detail.then(() => requestAnimationFrame(() => hydrateIcons(body)));
  });

  const text = (key: string | null | undefined) => {
    const raw = key ? Loc.raw(key) : undefined;
    return raw !== undefined ? Loc.format(raw, { icon: Loc.icon }) : '';
  };
  /** The one the game shows when no trigger decides: the first without a trigger, else the first */
  const pick = (list: EventChoice[]) => list.find(choice => !choice.trigger) ?? list[0];
  /** The picture's sprite: like the game, "muslimgfx_X" falls back to plain "X" when there's none for that culture */
  const pictureSprite = (value: string) => iconSpriteName(value) ?? iconSpriteName(value.replace(/^[a-z]+gfx_/i, ''));
  /** What the game shows for a block; '' when there's nothing (or only hidden script) */
  const describe = (event: EventDetail, block: EventDetail['trigger'], mode: 'trigger' | 'effect') =>
    block?.length ? Describe.describe(block, mode, { scope: event.kind, showHidden: false, markScripted: false }) : '';

  /** What an option does, as its tooltip: when it's offered, then its effects and the event's `after` */
  function optionHTML(event: EventDetail, option: EventOption) {
    const available = describe(event, option.trigger, 'trigger');
    const effects = describe(event, option.effects, 'effect') + describe(event, event.after, 'effect');
    return (available ? `<div class="tt-sec">Available if</div>${available}` : '')
      + (effects || '<div class="dim">Nothing visible happens</div>');
  }

  /** Hovering an option: its tooltip (a cut-off one just fades out: clicking the option closes the event) */
  function showTip(html: string, event: MouseEvent) {
    tip = { html, x: event.clientX, y: event.clientY, hint: '' };
  }

  function moveTip(event: MouseEvent) {
    if (tip) {
      tip = { ...tip, x: event.clientX, y: event.clientY };
    }
  }

  function openEvent(id: string) {
    stack = [...stack, id];
    tip = null;
    body?.scrollTo({ top: 0 });
  }

  /** Choosing an option: on to the event it fires, as the game would show next; none: the event is over */
  function choose(html: string) {
    const next = html.match(/data-event="([^"]+)"/)?.[1];
    if (next) {
      openEvent(next); // event ids are plain words: escaping left them as they were
    } else {
      onclose();
    }
  }

  function onclick(event: MouseEvent) {
    const place = (event.target as HTMLElement).closest<HTMLElement>('[data-place]');
    if (place?.dataset.place && onplace) {
      onplace(place.dataset.place, place.textContent?.trim() || place.dataset.place);
      return;
    }
    const link = (event.target as HTMLElement).closest<HTMLElement>('[data-event]');
    if (link?.dataset.event && link.dataset.event !== current) {
      openEvent(link.dataset.event);
    }
  }

  function onbackdrop(event: MouseEvent) {
    if (event.target === event.currentTarget) {
      onclose();
    }
  }

  // Escape closes this window only, not the Details panel behind it
  function onkeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && !covered) {
      event.stopPropagation();
      onclose();
    }
  }
</script>

<svelte:window onkeydowncapture={onkeydown} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="backdrop" onclick={onbackdrop}>
  <div class="window" role="dialog" aria-modal="true" tabindex="-1" bind:this={body} {onclick}>
    <div class="bar">
      {#if stack.length > 1}<button onclick={() => { stack = stack.slice(0, -1); tip = null; }}>‹ Back</button>{/if}
      <button class="close" title="Close (Esc)" onclick={onclose}>×</button>
    </div>
    {#await detail}
      <div class="dim">Loading…</div>
    {:then event}
      {#if !event}
        <div class="dim">Couldn't find this event in the event files.</div>
      {:else}
        {@const desc = pick(event.descs)}
        {@const picture = pick(event.pictures)}
        {@const sprite = picture && pictureSprite(picture.value)}
        <div class="title">{@html text(event.title) || Loc.escape(event.title)}</div>
        {#if sprite}
          <div class="picture"><Sprite name={sprite} /></div>
        {:else if picture}
          <div class="note center">Picture <code>{picture.value}</code> isn't defined in the game or the mod</div>
        {/if}
        {#if desc}<div class="desc">{@html text(desc.value) || `<code>${Loc.escape(desc.value)}</code>`}</div>{/if}
        {#if event.descs.length > 1 || event.pictures.length > 1}
          <div class="note">The text{event.pictures.length > 1 ? ' and picture' : ''} can change with the situation; this is the default one.</div>
        {/if}

        {@const trigger = describe(event, event.trigger, 'trigger')}
        {@const immediate = describe(event, event.immediate, 'effect')}
        {#if trigger}
          <h3>{event.triggeredOnly ? 'Only happens if' : 'Can happen when'}</h3>
          {@html trigger}
        {/if}
        {#if immediate}
          <h3>When it happens</h3>
          {@html immediate}
        {/if}

        <div class="options">
          {#each event.options as option, i (i)}
            {@const html = optionHTML(event, option)}
            <div class="option">
              <button class="button" class:conditional={!!option.trigger}
                onclick={() => choose(html)}
                onmouseenter={mouse => showTip(html, mouse)}
                onmousemove={moveTip}
                onmouseleave={() => { tip = null; }}>
                {@html text(option.name) || Loc.escape(option.name || 'OK')}
              </button>
            </div>
          {/each}
        </div>
      {/if}
    {/await}
  </div>
</div>

<Tooltip {tip} />

<style>
  .backdrop { position: fixed; inset: 0; z-index: 200; background: #0009; display: flex; align-items: center; justify-content: center; }
  .window { width: 560px; max-width: calc(100vw - 32px); max-height: calc(100vh - 32px); overflow: auto; padding: 14px 18px 18px; position: relative;
    background: rgba(18,15,11,.98); border: 1px solid #806a3a; border-radius: 6px; box-shadow: 0 10px 40px #000c; font-size: 13px; }
  /* Back and close sit in the corners, beside the title, not on a row of their own */
  .bar { position: absolute; top: 10px; left: 10px; right: 10px; display: flex; align-items: center; pointer-events: none; }
  .bar button { pointer-events: auto; }
  .bar .close { margin-left: auto; padding: 0 8px; font-size: 18px; }
  .title { text-align: center; color: var(--gold); font-size: 18px; font-weight: 700; margin: 0 70px 10px; min-height: 26px; }
  .picture { display: flex; justify-content: center; margin-bottom: 10px; }
  .picture :global(img) { max-width: 100%; border: 2px solid #5a4a2a; box-shadow: 0 2px 10px #000a; }
  .desc { line-height: 1.45; }
  .note { color: var(--dim); font-size: 12px; margin-top: 6px; }
  .note.center { text-align: center; margin: 0 0 10px; }
  h3 { color: var(--gold); font-size: 14px; margin: 14px 0 4px; border-bottom: 1px solid var(--line); padding-bottom: 3px; }
  .options { display: flex; flex-direction: column; gap: 8px; margin-top: 14px; }
  .button { display: block; width: 100%; text-align: center; padding: 7px 12px; color: var(--text); font: inherit; font-weight: 600; cursor: pointer;
    background: linear-gradient(#4a3c26, #2c2418); border: 1px solid #806a3a; border-radius: 4px; }
  .button:hover { background: linear-gradient(#5c4a2e, #3a2f1f); border-color: var(--gold); }
  /* only offered when its trigger holds */
  .button.conditional { border-style: dashed; }
  /* events an effect fires open here too */
  .window :global(:is(.ev-link, .pl-link)) { cursor: pointer; text-decoration: underline dotted; }
  .window :global(:is(.ev-link, .pl-link):hover) { text-decoration-style: solid; }
</style>
