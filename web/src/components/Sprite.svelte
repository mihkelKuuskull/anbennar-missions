<!-- An <img> for a sprite name; renders nothing until (or unless) the sprite decodes. -->
<script lang="ts">
  import { spriteURL } from '../lib/img/sprites';

  let { name, frame = 0, class: cls = undefined }: { name: string | null | undefined; frame?: number; class?: string } = $props();
  const url = $derived(name ? spriteURL(name, frame) : null);
</script>

{#await url then src}{#if src}<img class={cls} src={src} alt="">{/if}{/await}
