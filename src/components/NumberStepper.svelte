<script lang="ts">
  // 数字步进输入框，提供范围内的递增、递减和直接输入。
  import IconMinus from "@tabler/icons-svelte/icons/minus";
  import IconPlus from "@tabler/icons-svelte/icons/plus";
  import ClearableInput from "./ClearableInput.svelte";

  export let inputId: string | undefined = undefined;
  export let label: string;
  export let value: number | string;
  export let current: number;
  export let min: number;
  export let max: number;
  export let disabled = false;
  export let allowEmpty = false;
  export let onInput: (value: string) => void;
  export let onStep: (value: number) => void;
  export let onBlur: () => void = () => {};
  export let onKeydown: (event: KeyboardEvent) => void = () => {};

  function step(direction: number) {
    const parsed = Number(value);
    const base = String(value).trim() && Number.isFinite(parsed) ? Math.round(parsed) : current;
    onStep(Math.min(max, Math.max(min, base + direction)));
  }
</script>

<div class="number-stepper" role="group" aria-label={label}>
  <button type="button" aria-label={`减少${label}`}
    disabled={disabled || current <= min} on:click={() => step(-1)}><IconMinus size={16} aria-hidden="true" /></button>
  <ClearableInput id={inputId} type="number" {min} {max} {value} {disabled} clearable={false}
    fallbackValue={allowEmpty ? undefined : current} ariaLabel={label} onValueChange={onInput} {onBlur} {onKeydown} />
  <button type="button" aria-label={`增加${label}`}
    disabled={disabled || current >= max} on:click={() => step(1)}><IconPlus size={16} aria-hidden="true" /></button>
</div>

<style>
  .number-stepper { display: grid; grid-template-columns: 32px minmax(28px, 1fr) 32px; align-items: stretch; width: 100%; min-width: 0; height: 34px; border: var(--composite-border-width, 0px) solid var(--field-border); border-radius: var(--radius-control); background: var(--field); }
  .number-stepper button { display: inline-flex; align-items: center; justify-content: center; min-width: 0; padding: 0; border-radius: 6px; color: var(--text-secondary); }
  .number-stepper :global(.clearable-input), .number-stepper :global(.clearable-input-field) { min-width: 0; width: 100%; height: 100%; background: transparent; }
  .number-stepper :global(input) { box-sizing: border-box; width: 100%; min-width: 0; height: 100%; padding: 0 2px !important; border: 0; border-radius: 4px; text-align: center; font-variant-numeric: tabular-nums; appearance: textfield; background: transparent !important; }
  .number-stepper :global(input::-webkit-inner-spin-button), .number-stepper :global(input::-webkit-outer-spin-button) { margin: 0; -webkit-appearance: none; }
</style>
