<!-- The political map on a canvas you can zoom (wheel) and drag. It reports the province under the mouse and clicks
     on one. With a highlight the rest of the map is dimmed and the highlight layer is drawn over it. -->
<script lang="ts">
  import { onMount } from 'svelte';
  import type { PoliticalMap } from '../lib/data/political-map';
  import type { Highlight } from '../lib/data/map-highlight';

  interface Props {
    map: PoliticalMap;
    highlight?: Highlight | null;
    /** the part of the map to show at first (map pixels); none: the whole map */
    focus?: { x0: number; y0: number; x1: number; y1: number } | null;
    /** a pointer cursor instead of the hand: what's under the mouse can be clicked */
    pointer?: boolean;
    /** the mouse is over this province (0: none) */
    onhover: (id: number, event: MouseEvent) => void;
    /** the mouse left the map, or started dragging it */
    onleave: () => void;
    onpick?: (id: number, event: MouseEvent) => void;
  }
  let { map, highlight = null, focus = null, pointer = false, onhover, onleave, onpick }: Props = $props();

  let viewport = $state<HTMLElement>();
  let canvas = $state<HTMLCanvasElement>();
  let overlay = $state<HTMLCanvasElement>();
  // the map's top-left corner in the viewport, and pixels on screen per map pixel
  let left = $state(0), top = $state(0), scale = $state(1);

  onMount(() => {
    requestAnimationFrame(() => fit());
  });

  // wheel zoom has to cancel the page's own scrolling, which a passive listener can't
  $effect(() => {
    viewport?.addEventListener('wheel', onwheel, { passive: false });
    return () => viewport?.removeEventListener('wheel', onwheel);
  });

  // copy the drawn map (kept between visits) onto the page
  $effect(() => {
    canvas?.getContext('2d')?.drawImage(map.canvas, 0, 0);
  });

  // the highlight layer, over its part of the map
  $effect(() => {
    if (highlight && overlay) {
      // the canvas keeps the last layer when the new one has the same size
      const context = overlay.getContext('2d');
      context?.clearRect(0, 0, highlight.width, highlight.height);
      context?.drawImage(highlight.canvas, 0, 0);
    }
  });

  /** The smallest zoom: the whole map in view */
  const minScale = () => viewport ? Math.min(viewport.clientWidth / map.width, viewport.clientHeight / map.height) : 1;

  /** Show a part of the map (the focus unless another is given) with room around it, or the whole map */
  export function fit(whole = false, part = focus) {
    if (!viewport) {
      return;
    }
    const box = !whole && part;
    if (!box) {
      scale = minScale();
      left = (viewport.clientWidth - map.width * scale) / 2;
      top = (viewport.clientHeight - map.height * scale) / 2;
      return;
    }
    // a small place gets more room around it, so its neighbours show too
    const width = box.x1 - box.x0 + 1, height = box.y1 - box.y0 + 1;
    const room = Math.max(60, Math.max(width, height) * 0.25);
    const fitted = Math.min(viewport.clientWidth / (width + room * 2), viewport.clientHeight / (height + room * 2));
    scale = Math.min(6, Math.max(minScale(), fitted));
    left = viewport.clientWidth / 2 - (box.x0 + width / 2) * scale;
    top = viewport.clientHeight / 2 - (box.y0 + height / 2) * scale;
    clamp();
  }

  /** Keep the map on screen: centred along a side where it's smaller than the viewport */
  function clamp() {
    if (!viewport) {
      return;
    }
    const clampAxis = (pos: number, size: number, room: number) => size <= room ? (room - size) / 2 : Math.min(0, Math.max(room - size, pos));
    left = clampAxis(left, map.width * scale, viewport.clientWidth);
    top = clampAxis(top, map.height * scale, viewport.clientHeight);
  }

  function onwheel(event: WheelEvent) {
    if (!viewport) {
      return;
    }
    event.preventDefault();
    const rect = viewport.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    const next = Math.min(8, Math.max(minScale(), scale * Math.exp(-event.deltaY * 0.0015)));
    left = x - (x - left) * next / scale;
    top = y - (y - top) * next / scale;
    scale = next;
    clamp();
  }

  /** The province under the mouse, 0 when there's none (off the map) */
  function provinceAt(event: MouseEvent) {
    if (!viewport) {
      return 0;
    }
    const rect = viewport.getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left - left) / scale), y = Math.floor((event.clientY - rect.top - top) / scale);
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) {
      return 0;
    }
    return map.pixels[y * map.width + x];
  }

  // dragging pans the map; a press that hardly moves is a click
  let drag: { x: number; y: number; left: number; top: number; moved: boolean } | null = null;

  function onpointerdown(event: PointerEvent) {
    if (event.button !== 0) {
      return;
    }
    drag = { x: event.clientX, y: event.clientY, left, top, moved: false };
    viewport?.setPointerCapture(event.pointerId);
  }

  function onpointermove(event: PointerEvent) {
    if (drag) {
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      drag.moved ||= Math.abs(dx) + Math.abs(dy) > 4;
      if (drag.moved) {
        left = drag.left + dx;
        top = drag.top + dy;
        clamp();
        onleave();
        return;
      }
    }
    onhover(provinceAt(event), event);
  }

  function onpointerup(event: PointerEvent) {
    const wasClick = drag && !drag.moved;
    drag = null;
    const id = wasClick ? provinceAt(event) : 0;
    if (id) {
      onpick?.(id, event);
    }
  }

  function onpointerleave() {
    if (!drag) {
      onleave();
    }
  }
</script>

<svelte:window onresize={clamp} />

<div class="viewport" bind:this={viewport} class:pointer {onpointerdown} {onpointermove} {onpointerup} {onpointerleave} role="img" aria-label="Political map">
  <div class="layer" style:transform="translate({left}px, {top}px) scale({scale})">
    <canvas bind:this={canvas} class:dim={!!highlight} width={map.width} height={map.height}></canvas>
    {#if highlight}
      <canvas bind:this={overlay} width={highlight.width} height={highlight.height} style:left="{highlight.x}px" style:top="{highlight.y}px"></canvas>
    {/if}
  </div>
</div>

<style>
  .viewport { flex: 1; position: relative; overflow: hidden; background: #1f2c38; cursor: grab; touch-action: none; user-select: none; }
  .viewport.pointer { cursor: pointer; }
  .viewport:active { cursor: grabbing; }
  .layer { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
  canvas { position: absolute; left: 0; top: 0; display: block; }
  /* with a highlight, the rest of the map steps back */
  canvas.dim { filter: brightness(.45) saturate(.6); }
</style>
