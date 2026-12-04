// 配置 Vite 的 Svelte 编译和生产构建分包。

import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [svelte()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          "vendor-config-yaml": ["yaml"],
          "vendor-password-strength": ["@zxcvbn-ts/core", "@zxcvbn-ts/language-common"],
        },
      },
    },
  },
});
