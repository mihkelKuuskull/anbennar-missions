<!-- Hover tooltip that follows the mouse and stays inside the window. tip: { html, x, y } or null -->
<script lang="ts" module>
  export interface Tip { html: string; x: number; y: number }
</script>

<script lang="ts">
  import { hydrateIcons } from './lib/img/sprites';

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
  <div id="tooltip" bind:this={el} class:clipped style:left="{left}px" style:top="{top}px">{@html tip.html}</div>
{/if}
