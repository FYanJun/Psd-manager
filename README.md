# Psd Manager（设备密码管理器）

用于管理服务器、交换机、路由器、NAS 等设备的桌面密码管理器。按设备分类保存连接地址、登录账号和密码历史，在需要时快速查找、复制或更新。数据加密保存在本机，无需注册账号或部署服务。

[![最新版本](https://img.shields.io/github/v/release/FYanJun/Psd-manager?display_name=tag)](https://github.com/FYanJun/Psd-manager/releases/latest)
[![构建发布](https://github.com/FYanJun/Psd-manager/actions/workflows/release.yml/badge.svg)](https://github.com/FYanJun/Psd-manager/actions/workflows/release.yml)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](LICENSE)

## 下载与安装

**[前往 GitHub Releases 下载](https://github.com/FYanJun/Psd-manager/releases/latest)**，在发布页的 **Assets** 中选择对应文件。

| 平台 | 版本 | 下载文件 |
| --- | --- | --- |
| Windows 10/11 x64 | 安装版 | `PsdManager-{version}-windows-x64-installer.exe` |
| Windows 10/11 x64 | 便携版 | `PsdManager-{version}-windows-x64-portable.exe` |
| macOS Apple Silicon（arm64） | DMG 安装包 | `PsdManager-{version}-macos-arm64-installer.dmg` |

### Windows

安装版按向导安装。便携版放在可写目录中，可直接运行。迁移便携版时，一并复制 EXE 和同目录下的 `Psd Manager/` 数据文件夹。系统缺少运行环境时，请安装 [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)。

### macOS

打开 DMG，将应用拖入「应用程序」目录。发布包目前未配置 Apple Developer ID 签名和公证。如果系统提示「应用已损坏，无法打开」，请先核实文件来自本项目的 GitHub Releases，再运行以下命令并重新打开应用。

```bash
xattr -dr com.apple.quarantine "/Applications/Psd Manager.app"
```

## 快速开始

1. 在左侧选择或新建设备类型，在中间的列表添加设备。可填写 IP 地址、其他连接地址、资产编号、序列号、品牌／型号和位置。
2. 选中设备，在右侧详情添加登录账号。一台设备可保存多个账号，各自维护当前密码与历史。
3. 使用顶栏搜索设备，也可按设备类型浏览和排序。更新密码时，在账号详情填写新密码和修改原因，也可使用顶栏的密码生成器生成新密码。
4. 在「设置 → 安全」开启「启动时要求密码」，并将恢复文件单独保存。启用启动密码后，可设置闲置自动锁定。

关闭窗口后应用会驻留系统托盘。要完全退出，请在托盘菜单选择「关闭程序」。

## 主要功能

- 自定义设备类型和颜色，类型名称的首字会显示在色块中。按设备名称、连接地址及其名称、资产编号、序列号、品牌／型号或位置搜索。
- 查看和复制当前密码，回看或恢复旧密码。生成随机密码时可设置长度、字符类型和排除规则。
- 批量更新设备位置或品牌／型号、修改密码、整理账号标签，也可批量删除设备或账号。
- 支持浅色、深色和跟随系统主题，可设置登录后在托盘启动。

应用以单机方式运行。改密只更新资产库里的记录，设备上的实际密码需在设备端修改。

## 数据保护、备份与导入导出

### 数据目录与启动密码

通过「设置 → 关于」查看实际数据目录。安装版使用系统用户数据目录，Windows 便携版使用 EXE 旁的 `Psd Manager/`。每种运行环境使用一个资产库，`data/` 保存加密资产库和本地恢复副本，`config/` 保存应用偏好和窗口状态。

资产库使用 AES-256-GCM 加密。启用启动密码后，通过 Argon2id 派生密钥来保护资产库密钥。未设置启动密码时，解密密钥保存在库目录中，取得完整目录的人可以解密数据。

### 快照、加密备份与配置文件

以下操作均可从「设置 → 数据」进入。

| 用途 | 入口 | 内容 |
| --- | --- | --- |
| 找回误删或覆盖的记录 | 数据快照 | 在本机还原设备、账号和密码历史 |
| 定期备份或跨电脑迁移 | 创建加密备份／从加密备份恢复 | 使用独立备份密码保护的 `.psdbackup`，包含设备、账号、密码历史和快照，适用于 Windows 与 macOS 之间迁移 |
| 交换或编辑设备账号资料 | 导入配置／导出配置 | JSON、YAML 和 Excel（XLSX）。JSON 和 YAML 包含密码历史，Excel 的「设备账号」工作表保存当前密码，每个账号一行 |

恢复加密备份会覆盖当前资产数据，并保留当前应用偏好及启动密码设置。请妥善保管备份密码。导入 JSON 或 YAML 可选择「仅新增」或「全部覆盖」。导入 Excel 时，可逐台确认是否覆盖同名设备。

> [!IMPORTANT]
> JSON、YAML 和 Excel 导出的账号和密码均为明文。请将导出文件保存在可信位置，完整备份使用 `.psdbackup`。

## 从源码运行

推荐使用 Node.js 24 LTS、npm 和 Rust stable。macOS 需要 Xcode Command Line Tools，Windows 需要 Visual Studio C++ Build Tools、Windows SDK 和 WebView2。安装步骤见 [Tauri 2 开发前置条件](https://v2.tauri.app/start/prerequisites/)。

```bash
git clone https://github.com/FYanJun/Psd-manager.git
cd Psd-manager
npm ci
npm run tauri:dev
```

`npm run dev` 可在浏览器预览界面，访问 <http://127.0.0.1:5173>。加密存储、备份恢复、系统托盘和原生文件对话框需在 Tauri 桌面窗口中验证。

| 命令 | 用途 |
| --- | --- |
| `npm run check:type` | TypeScript 类型检查 |
| `npm run check:rust-format` | Rust 格式检查 |
| `npm run check:rust` | Rust 编译检查 |
| `npm run test:rust` | Rust 库测试 |
| `npm run build` | 构建前端资源到 `dist/` |
| `npm run tauri -- build` | 构建当前平台的桌面应用和安装包 |

前端使用 Svelte 5、TypeScript、Vite 和 Bits UI，代码位于 [`src/`](src/)。桌面集成、加密和文件读写使用 Tauri 2 和 Rust，代码位于 [`src-tauri/`](src-tauri/)。桌面安装包位于 `src-tauri/target/release/bundle/`。跨平台发布由 [GitHub Actions](.github/workflows/release.yml) 在推送 `v*` 标签时构建。

## 反馈与贡献

欢迎通过 [Issues](https://github.com/FYanJun/Psd-manager/issues) 报告问题或提出功能建议，也欢迎提交 Pull Request。反馈时请附上应用版本、操作系统和复现步骤。示例和截图请使用虚构数据。

## 开源协议

Copyright (C) 2026 FanYanJun。

本项目采用 [GNU Affero General Public License v3.0 only（AGPL-3.0-only）](LICENSE)。第三方依赖和素材遵循各自的许可证及版权声明。界面图标的授权见[第三方图标声明](public/THIRD_PARTY_NOTICES.txt)。
