<!-- An <img> for a sprite name; renders nothing until (or unless) the sprite decodes. -->
<script>
  import { spriteURL } from './lib/sprites.js';

  let { name, class: cls = undefined } = $props();
  const url = $derived(name ? spriteURL(name) : null);
</script>

{#await url then u}{#if u}<img class={cls} src={u} alt="">{/if}{/await}
