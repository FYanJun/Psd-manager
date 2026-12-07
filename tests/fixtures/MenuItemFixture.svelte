<script lang="ts">
  import { DropdownMenu } from "bits-ui";
  import IconPencil from "@tabler/icons-svelte/icons/pencil";
  import MenuItem from "../../src/components/MenuItem.svelte";

  export let label = "编辑设备";
  export let onSelect: () => void = () => {};
  export let checked: boolean | undefined = undefined;
  export let disabled = false;
  export let danger = false;
  export let tooltip: string | undefined = undefined;
</script>

<DropdownMenu.Root open>
  <DropdownMenu.ContentStatic>
    <DropdownMenu.RadioGroup bind:value={() => checked ? "selected" : "", () => {}}>
      <MenuItem icon={IconPencil} {label} {onSelect} {checked} {disabled} {danger} {tooltip}
        radioValue={checked === undefined ? undefined : "selected"} closeOnSelect={false} />
    </DropdownMenu.RadioGroup>
  </DropdownMenu.ContentStatic>
</DropdownMenu.Root>
