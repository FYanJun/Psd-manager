// 前端入口，在页面容器中挂载 Svelte 应用并加载全局样式。

import App from "./App.svelte";
import "./styles.css";
import { mount } from "svelte";

const app = mount(App, {
  target: document.getElementById("app")!,
});

export default app;
