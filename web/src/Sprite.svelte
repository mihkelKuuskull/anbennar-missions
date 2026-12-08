<!-- An <img> for a sprite name; renders nothing until (or unless) the sprite decodes. -->
<script lang="ts">
  import { spriteURL } from './lib/sprites';

  let { name, class: cls = undefined }: { name: string | null | undefined; class?: string } = $props();
  const url = $derived(name ? spriteURL(name) : null);
</script>

{#await url then u}{#if u}<img class={cls} src={u} alt="">{/if}{/await}
