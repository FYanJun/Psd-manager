import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { createServer } from "vite";

const luminance = color => color.match(/[\d.]+/g).slice(0, 3).map(Number)
  .map(value => value / 255).map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
  .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
const contrast = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
const opaqueBackground = pair => {
  const channels = pair.background.match(/[\d.]+/g).map(Number);
  if (channels.length < 4) return pair.background;
  const base = pair.base.match(/[\d.]+/g).slice(0, 3).map(Number);
  return `rgb(${channels.slice(0, 3).map((value, index) => value * channels[3] + base[index] * (1 - channels[3])).join(", ")})`;
};
const relativeLuminance = color => luminance(color);

test("custom type colors keep their background and readable text across themes", { timeout: 90000 }, async () => {
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright"));
  const cacheDir = await mkdtemp(join(tmpdir(), "psd-custom-color-contrast-"));
  const server = await createServer({ cacheDir, logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false, watch: null } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage();
    await page.goto(server.resolvedUrls.local[0]);
    await page.getByRole("button", { name: "设置", exact: true }).waitFor();
    for (const theme of ["light", "dark"]) {
      const result = await page.evaluate(async theme => {
        document.documentElement.dataset.theme = theme;
        const { typeColorStyle, iconColorStyle } = await import("/src/lib/color.ts");
        const sample = document.createElement("span");
        document.body.append(sample);
        const read = (className, style) => {
          sample.className = className;
          sample.style.cssText = style;
          const computed = getComputedStyle(sample);
          return { foreground: computed.color, background: computed.backgroundColor };
        };
        const hex = value => value.toString(16).padStart(2, "0");
        const colors = new Set(["#00ff00", "#808080", "#757575", "#767676", "#777777", "#ffffff", "#000000"]);
        for (let value = 0; value <= 255; value += 1) colors.add(`#${hex(value).repeat(3)}`);
        for (const red of [0, 64, 128, 192, 255]) {
          for (const green of [0, 64, 128, 192, 255]) {
            for (const blue of [0, 64, 128, 192, 255]) colors.add(`#${hex(red)}${hex(green)}${hex(blue)}`);
          }
        }
        const swatches = Array.from(colors, color => ({ color, ...read("type-custom", typeColorStyle(color)) }));
        const normalized = typeColorStyle("  #00FF00  ");
        const icon = read("item-icon icon-custom icon-custom-00ff00", iconColorStyle("item-icon icon-custom icon-custom-00FF00"));
        const unchanged = ["blue", "#fff", "#gg0000", "", "#00ff00; color: red"].map(value => ({ value, style: typeColorStyle(value) }));
        const namedIcon = iconColorStyle("item-icon icon-blue");
        sample.remove();
        return { swatches, normalized, icon, unchanged, namedIcon };
      }, theme);
      for (const swatch of result.swatches) {
        const ratio = contrast(swatch.foreground, swatch.background);
        assert.ok(ratio >= 4.5, `${theme} custom ${swatch.color}: ${ratio.toFixed(3)}:1`);
        const expected = swatch.color.slice(1).match(/../g).map(value => Number.parseInt(value, 16));
        assert.equal(swatch.background, `rgb(${expected.join(", ")})`, `${theme}: preserve ${swatch.color}`);
      }
      assert.match(result.normalized, /^--custom-type-color: #00ff00;/);
      const { foreground, background } = result.swatches.find(swatch => swatch.color === "#00ff00");
      assert.deepEqual(result.icon, { foreground, background });
      assert.ok(result.unchanged.every(({ style }) => style === ""), JSON.stringify(result.unchanged));
      assert.equal(result.namedIcon, "");
    }
  } finally {
    await browser?.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});

test("theme text and placeholders retain AA contrast and respect reduced motion", { timeout: 90000 }, async () => {
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright"));
  const cacheDir = await mkdtemp(join(tmpdir(), "psd-theme-contrast-"));
  const server = await createServer({ cacheDir, logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false, watch: null } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(server.resolvedUrls.local[0]);
    await page.getByRole("button", { name: "设置", exact: true }).waitFor();
    let darkTokens;
    for (const theme of ["light", "dark"]) {
      await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
      const pairs = await page.evaluate(() => {
        const sample = document.createElement("span");
        document.body.append(sample);
        const resolve = token => { sample.style.color = `var(${token})`; return getComputedStyle(sample).color; };
        const pairs = [
          ["secondary on subtle surface", "--text-secondary", "--surface-subtle"],
          ["secondary on hover", "--text-secondary", "--control-hover"],
          ["placeholder on field", "--text-placeholder", "--field"],
        ].map(([label, foreground, background]) => ({ label, foreground: resolve(foreground), background: resolve(background), base: resolve("--surface") }));
        sample.remove();
        const input = document.querySelector('.search-box input');
        pairs.push({ label: "rendered search placeholder", foreground: getComputedStyle(input, "::placeholder").color, background: resolveBackground(input) });
        function resolveBackground(element) {
          for (; element; element = element.parentElement) {
            const color = getComputedStyle(element).backgroundColor;
            if (color !== "rgba(0, 0, 0, 0)" && color !== "transparent") return color;
          }
          throw new Error("Missing opaque background");
        }
        return pairs;
      });
      for (const pair of pairs) {
        const ratio = contrast(pair.foreground, opaqueBackground(pair));
        assert.ok(ratio >= 4.5, `${theme} ${pair.label}: ${ratio.toFixed(2)}:1`);
      }
      const scheme = await page.locator("html").evaluate(element => getComputedStyle(element).colorScheme);
      assert.equal(scheme, theme);
      if (theme === "dark") {
        const palette = await page.evaluate(() => {
          const names = ["blue", "cyan", "rose", "indigo", "sand", "gold", "dark"];
          const icons = ["icon-cyan", "icon-router", "icon-rose", "icon-indigo", "icon-sand", "icon-gold", "icon-dark"];
          const sample = document.createElement("span");
          sample.style.position = "fixed";
          sample.style.visibility = "hidden";
          document.body.append(sample);
          const read = className => {
            sample.className = className;
            const style = getComputedStyle(sample);
            return { foreground: style.color, background: style.backgroundColor };
          };
          const result = {
            chips: names.map(name => ({ name, ...read(`type-${name}`) })),
            icons: icons.map(name => ({ name, ...read(name) })),
            surfaces: ["--app-background", "--surface", "--surface-muted", "--surface-subtle"].map(name => {
              sample.style.color = `var(${name})`;
              return getComputedStyle(sample).color;
            }),
            primary: getComputedStyle(document.documentElement).getPropertyValue("--primary-fill").trim(),
          };
          sample.remove();
          return result;
        });
        for (const swatch of [...palette.chips, ...palette.icons]) {
          const ratio = contrast(swatch.foreground, swatch.background);
          assert.ok(ratio >= 4.5, `dark ${swatch.name} type label: ${ratio.toFixed(2)}:1`);
          assert.ok(relativeLuminance(swatch.background) < 0.12, `dark ${swatch.name} should use a subdued dark swatch`);
        }
        const levels = palette.surfaces.map(relativeLuminance);
        assert.ok(levels.every((value, index) => index === 0 || value > levels[index - 1]), `dark surfaces should step from canvas to subtle: ${levels}`);
        assert.equal(palette.primary, "#a8c7ed", "dark primary actions use a softened blue");
        const appearance = await page.evaluate(() => {
          const sample = document.createElement("span");
          document.body.append(sample);
          const resolve = token => {
            sample.style.color = `var(${token})`;
            return getComputedStyle(sample).color;
          };
          const surfaces = ["--surface-canvas", "--surface", "--surface-elevated", "--surface-muted", "--surface-subtle", "--field", "--control-hover", "--selection-fill", "--sidebar-active"];
          const foregrounds = ["--app-text", "--text-strong", "--text-secondary", "--text-quiet", "--text-placeholder", "--blue"];
          const pairs = foregrounds.flatMap(foreground => surfaces.map(background => ({
            label: `${foreground} on ${background}`, foreground: resolve(foreground), background: resolve(background),
          })));
          pairs.push(...[
            ["--danger-panel-text", "--danger-panel"], ["--danger-panel-text", "--danger-subtle-hover"],
            ["--warning-text", "--warning-fill"], ["--tooltip-text", "--tooltip-background"],
            ["--selection-text", "--selection-fill"], ["--toast-success", "--surface-elevated"],
            ["--app-text", "--surface-step-1"], ["--strength-weak", "--surface"],
          ].map(([foreground, background]) => ({ label: `${foreground} on ${background}`, foreground: resolve(foreground), background: resolve(background) })));
          const layers = ["--surface-canvas", "--surface", "--surface-elevated"].map(resolve);
          sample.remove();
          const floats = ["modal", "generator-drawer", "action-popover", "type-combo-popover"].map(className => {
            const element = document.createElement("div");
            element.className = className;
            document.body.append(element);
            const style = getComputedStyle(element);
            const result = { className, background: style.backgroundColor };
            element.remove();
            return result;
          });
          const root = getComputedStyle(document.documentElement);
          const tokens = Object.fromEntries(Array.from(root).filter(name => name.startsWith("--")).sort().map(name => [name, root.getPropertyValue(name).trim()]));
          return { pairs, layers, floats, tokens };
        });
        for (const pair of appearance.pairs) {
          const ratio = contrast(pair.foreground, pair.background);
          assert.ok(ratio >= 4.5, `dark ${pair.label}: ${ratio.toFixed(2)}:1`);
        }
        assert.deepEqual(appearance.layers, ["rgb(18, 20, 24)", "rgb(27, 30, 36)", "rgb(37, 41, 49)"]);
        assert.ok(appearance.layers.map(relativeLuminance).every((value, index, levels) => index === 0 || value > levels[index - 1]));
        for (const floating of appearance.floats) {
          assert.equal(floating.background, appearance.layers[2], `${floating.className} is elevated`);
        }
        // Borders can be component-scoped; inspect an actual Svelte dialog rather than a bare class probe.
        await page.getByRole("button", { name: "设置", exact: true }).click();
        const dialogEdge = await page.getByRole("dialog").evaluate(element => {
          const style = getComputedStyle(element);
          return { background: style.backgroundColor, border: style.borderTopWidth, borderStyle: style.borderTopStyle, borderColor: style.borderTopColor };
        });
        assert.equal(dialogEdge.background, appearance.layers[2]);
        assert.equal(dialogEdge.border, "1px", "rendered dialog has a thin edge");
        assert.equal(dialogEdge.borderStyle, "solid");
        assert.ok(contrast(dialogEdge.borderColor, dialogEdge.background) > 1.3, "rendered dialog edge is distinct from its surface");
        await page.keyboard.press("Escape");
        await page.getByRole("dialog").waitFor({ state: "hidden" });
        darkTokens = appearance.tokens;
        assert.ok(darkTokens["--surface-step-1"] && darkTokens["--surface-step-2"]);

        // Use real pointer states so component specificity and shared state rules both apply.
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.evaluate(() => {
          const probe = document.createElement("div");
          probe.id = "theme-action-probe";
          probe.className = "detail-actions";
          probe.style.cssText = "position:fixed;top:0;left:0;z-index:2147483647;display:flex;padding:10px;background:var(--surface)";
          document.body.append(probe);
        });
        for (const [className, expectedText] of [
          ["primary-button", "rgb(23, 35, 51)"],
          ["drawer-action primary-action", "rgb(23, 35, 51)"],
          ["update-password-action", "rgb(23, 35, 51)"],
          ["danger-button", "rgb(50, 30, 36)"],
          ["tool-button accent", null],
          ["secondary-button danger-outline", null],
        ]) {
          await page.mouse.move(1000, 800);
          await page.evaluate(className => {
            const button = document.createElement("button");
            button.className = className;
            button.id = "theme-action-button";
            button.textContent = "Theme contrast probe";
            document.getElementById("theme-action-probe").append(button);
          }, className);
          const button = page.locator("#theme-action-button");
          const check = async state => {
            const colors = await button.evaluate(element => {
              const style = getComputedStyle(element);
              // color-mix() may serialize as oklab; a canvas pixel resolves it into sRGB.
              const canvas = document.createElement("canvas");
              canvas.width = canvas.height = 1;
              const context = canvas.getContext("2d", { willReadFrequently: true });
              const rgb = color => {
                context.clearRect(0, 0, 1, 1);
                context.fillStyle = color;
                context.fillRect(0, 0, 1, 1);
                const channels = Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3);
                return `rgb(${channels.join(", ")})`;
              };
              return { foreground: rgb(style.color), background: rgb(style.backgroundColor) };
            });
            if (expectedText) assert.equal(colors.foreground, expectedText, `${className} ${state} foreground`);
            const ratio = contrast(colors.foreground, colors.background);
            assert.ok(ratio >= 4.5, `${className} ${state} text contrast ${ratio.toFixed(2)}:1 (${colors.foreground} on ${colors.background})`);
          };
          await check("default");
          await button.hover();
          await check("hover");
          await page.mouse.down();
          try { await check("active"); } finally { await page.mouse.up(); }
          await button.evaluate(element => element.remove());
        }
        const checkbox = await page.evaluate(() => {
          const checkbox = document.createElement("span");
          checkbox.className = "account-checkbox checked";
          checkbox.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true"></svg>';
          document.getElementById("theme-action-probe").append(checkbox);
          const result = { foreground: getComputedStyle(checkbox.firstChild).color, background: getComputedStyle(checkbox).backgroundColor };
          document.getElementById("theme-action-probe").remove();
          return result;
        });
        assert.ok(contrast(checkbox.foreground, checkbox.background) >= 4.5, "checked account mark contrasts with softened primary fill");
        await page.emulateMedia({ reducedMotion: "no-preference" });
      }
    }
    await page.emulateMedia({ colorScheme: "dark" });
    const systemTokens = await page.evaluate(() => {
      document.documentElement.dataset.theme = "system";
      const root = getComputedStyle(document.documentElement);
      return Object.fromEntries(Array.from(root).filter(name => name.startsWith("--")).sort().map(name => [name, root.getPropertyValue(name).trim()]));
    });
    assert.deepEqual(systemTokens, darkTokens, "system dark and explicit dark share every theme token");
    const systemDarkBlue = await page.locator(".type-blue").evaluate(element => ({
      foreground: getComputedStyle(element).color,
      background: getComputedStyle(element).backgroundColor,
    }));
    assert.deepEqual(systemDarkBlue, { foreground: "rgb(166, 210, 255)", background: "rgb(32, 58, 84)" });
    await page.emulateMedia({ colorScheme: "light" });
    await page.waitForFunction(() => !matchMedia("(prefers-color-scheme: dark)").matches);
    // MediaQueryList and the app's resolved-theme listener settle separately.
    await page.waitForFunction(() => {
      const chip = document.querySelector(".type-blue");
      return chip && getComputedStyle(chip).backgroundColor === "rgb(205, 229, 255)";
    });
    const systemLightBlue = await page.locator(".type-blue").evaluate(element => ({
      foreground: getComputedStyle(element).color,
      background: getComputedStyle(element).backgroundColor,
    }));
    assert.deepEqual(systemLightBlue, { foreground: "rgb(15, 93, 168)", background: "rgb(205, 229, 255)" });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const motion = await page.getByRole("button", { name: "设置", exact: true }).evaluate(element => ({
      transition: getComputedStyle(element).transitionDuration,
      animation: getComputedStyle(element).animationName,
    }));
    assert.deepEqual(motion, { transition: "0s", animation: "none" });
  } finally {
    await browser?.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
