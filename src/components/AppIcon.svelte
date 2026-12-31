<script lang="ts">
  import { iconArtwork, type IconName } from "../lib/icon-artwork";

  export let name: IconName;
  export let size: number | string;
  export let stroke: number | undefined = undefined;

  let className = "";
  export { className as class };

  $: artwork = iconArtwork[name];
</script>

<svg
  width={size}
  height={size}
  viewBox={artwork.viewBox}
  class={["app-icon", artwork.outlined && "app-icon-outline", className].filter(Boolean).join(" ")}
  data-icon={name}
  aria-hidden="true"
  focusable="false"
  fill={artwork.fill}
  stroke={artwork.outlined ? "currentColor" : undefined}
  stroke-width={artwork.outlined ? stroke ?? 2 : undefined}
  stroke-linecap={artwork.outlined ? "round" : undefined}
  stroke-linejoin={artwork.outlined ? "round" : undefined}
>
  {@html artwork.body}
</svg>
