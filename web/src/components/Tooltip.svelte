<!-- Hover tooltip that follows the mouse and stays inside the window. tip: { html, x, y } or null -->
<script lang="ts" module>
  /** hint: shown over the bottom when the content is cut off (default: click the mission) */
  export interface Tip { html: string; x: number; y: number; hint?: string }
</script>

<script lang="ts">
  import { hydrateIcons } from '../lib/img/sprites';

  let { tip }: { tip: Tip | null } = $props();
  let el = $state<HTMLElement>();
  let left = $state(0), top = $state(0);
  let clipped = $state(false);

  // New content: fill in icons, then mark it if it's cut off at the bottom
  $effect(() => {
    if (!el || !tip) {
      return;
    }
    void tip.html;
    hydrateIcons(el);
    clipped = false;
    const frame = requestAnimationFrame(() => { clipped = !!el && el.scrollHeight > el.clientHeight + 2; });
    return () => cancelAnimationFrame(frame);
  });

  // Mouse moved (or content changed size): place it next to the cursor
  $effect(() => {
    if (!el || !tip) {
      return;
    }
    void tip.html;
    const pad = 16, width = el.offsetWidth, height = el.offsetHeight;
    let x = tip.x + pad, y = tip.y + pad;
    if (x + width > innerWidth - 8) {
      x = tip.x - width - pad;
    }
    if (x < 8) {
      x = 8;
    }
    if (y + height > innerHeight - 8) {
      y = Math.max(8, innerHeight - height - 8);
    }
    left = x; top = y;
  });
</script>

{#if tip}
  <div class="tooltip" bind:this={el} class:clipped data-hint={tip.hint ?? 'Click the mission to see everything'} style:left="{left}px" style:top="{top}px">{@html tip.html}</div>
{/if}

<style>
  .tooltip { position: fixed; z-index: 300; max-width: 520px; min-width: 260px; max-height: 80vh; overflow: hidden; background: rgba(12,10,8,.96);
    border: 1px solid #806a3a; border-radius: 6px; padding: 10px 12px; box-shadow: 0 6px 24px #000a; pointer-events: none; font-size: 13px; }
  .tooltip.clipped::after { content: attr(data-hint); position: absolute; left: 0; right: 0; bottom: 0; padding: 14px 12px 6px; text-align: center;
    background: linear-gradient(transparent, rgba(12,10,8,1) 55%); color: var(--gold); font-size: 12px; }
</style>
