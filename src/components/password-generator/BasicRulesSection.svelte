<script lang="ts">
  // 生成器基本规则区，提供密码长度和数字、符号最少数量设置。
  import { Slider } from "bits-ui";
  import NumberStepper from "../NumberStepper.svelte";
  import type { PasswordGeneratorActions } from "../../lib/view-models";

  const minimumLength = 3;
  const maximumLength = 24;
  const lengthPageStep = Math.round((maximumLength - minimumLength) / 10);

  export let generatorLength = 8;
  export let generatorLengthInput = "8";
  export let useNumbers = true;
  export let useSymbols = true;
  export let minimumNumbers = 2;
  export let minimumSymbols = 2;
  export let setGeneratorLength: PasswordGeneratorActions["setGeneratorLength"];
  export let setGeneratorMinimumNumbers: PasswordGeneratorActions["setGeneratorMinimumNumbers"];
  export let setGeneratorMinimumSymbols: PasswordGeneratorActions["setGeneratorMinimumSymbols"];
  export let handleGeneratorLengthInput: PasswordGeneratorActions["handleGeneratorLengthInput"];
  export let commitGeneratorLengthInput: PasswordGeneratorActions["commitGeneratorLengthInput"];
  export let handleGeneratorLengthKeydown: PasswordGeneratorActions["handleGeneratorLengthKeydown"];

  function handleSliderPageKey(event: KeyboardEvent) {
    if (event.key !== "PageUp" && event.key !== "PageDown") return;
    event.preventDefault();
    const direction = event.key === "PageUp" ? 1 : -1;
    const nextLength = Math.min(maximumLength, Math.max(minimumLength, generatorLength + direction * lengthPageStep));
    if (nextLength !== generatorLength) setGeneratorLength(nextLength);
  }
</script>

<section class="drawer-section">
  <h3>长度与数量</h3>

  <div class="quick-lengths" role="group" aria-label="常用密码长度">
    {#each [8, 12, 16, 24] as length}
      <button type="button" class:selected={generatorLength === length} aria-pressed={generatorLength === length} on:click={() => setGeneratorLength(length)}>{length}</button>
    {/each}
  </div>

  <div class="range-control drawer-range">
    <span class="generator-length-label">长度</span>
    <Slider.Root type="single" min={minimumLength} max={maximumLength} value={generatorLength}
      onValueChange={setGeneratorLength} class="generator-length-slider">
      <span class="generator-length-track">
        <Slider.Range class="generator-length-range" />
      </span>
      <Slider.Thumb index={0} class="generator-length-thumb" aria-label="拖动调整密码长度"
        onkeydown={handleSliderPageKey} />
    </Slider.Root>
    <NumberStepper label="密码长度" value={generatorLengthInput} current={generatorLength} min={minimumLength} max={maximumLength}
      onInput={handleGeneratorLengthInput} onStep={setGeneratorLength}
      onBlur={commitGeneratorLengthInput} onKeydown={handleGeneratorLengthKeydown} />
  </div>

  <div class="stepper-grid">
    <div class="number-control">
      <span>最少数字</span>
      <NumberStepper label="最少数字" value={minimumNumbers} current={minimumNumbers} min={0} max={generatorLength}
        disabled={!useNumbers} onInput={setGeneratorMinimumNumbers} onStep={setGeneratorMinimumNumbers} />
    </div>
    <div class="number-control">
      <span>最少符号</span>
      <NumberStepper label="最少符号" value={minimumSymbols} current={minimumSymbols} min={0} max={generatorLength}
        disabled={!useSymbols} onInput={setGeneratorMinimumSymbols} onStep={setGeneratorMinimumSymbols} />
    </div>
  </div>
</section>
