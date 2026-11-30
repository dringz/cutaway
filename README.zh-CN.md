<p align="center">
  <a href="https://dring.dev/cutaway/zh/">
    <img src="./client/src/assets/brand/cutaway-app-icon.png" width="84" height="84" alt="Cutaway 应用图标" />
  </a>
</p>

<h1 align="center">Cutaway</h1>

<p align="center">
  本地拉片与剪辑节奏分析工具，一眼看清好预告片是怎么剪出来的。
</p>

<p align="center">
  <a href="https://dring.dev/cutaway/zh/"><strong>官网</strong></a> ·
  <a href="#下载安装"><strong>下载安装</strong></a> ·
  <a href="https://dring.dev/cutaway/web/">在线试用</a> ·
  <a href="#你能用它做什么">你能用它做什么</a> ·
  <a href="#常用快捷键">快捷键</a> ·
  <a href="#从源码构建">从源码构建</a> ·
  <a href="./README.md">English</a>
</p>

<p align="center">
  <img src="./.github/readme/hero-zh.webp" width="100%" alt="Cutaway 中文工作台正在分析 Blender 开源短片 Charge，展示结构、镜头、节奏、音频与色彩多轨道" />
  <br />
  <sub>示例素材为 Blender 开源短片 <a href="https://studio.blender.org/films/charge"><em>Charge</em></a>（CC BY 4.0）。</sub>
</p>

拖入一支电影预告片、游戏 PV 或短片，Cutaway 会自动拆解出所有镜头切点，并把剪辑节奏变化、声音能量起伏与画面色彩走向平铺在同一条时间轴上。全部过程都在你的电脑本地离线完成——无需上传视频，无需注册账号，打开就能用。

## 你能用它做什么

- **一眼看懂整支片的节奏与情绪走向。** 导入视频后，镜头时长分布、剪辑快慢曲线、音频起伏和色彩变化同屏呈现，迅速看清铺垫、转折与高潮是如何配合的。
- **边看边标结构、写拉片笔记。** 在时间轴上划分故事段落，随手补切或删去多余切点，为关键镜头记下笔记——所有调整实时生效，支持随时撤销与重做。
- **像剪辑软件一样逐帧细看。** 流畅拖拽时间轴、循环播放单个镜头研究转场，或在 **工作台**、**故事板**、**监看** 三种视图间无缝切换，播放进度丝毫不中断。
- **把参考片库整理得井井有条。** 按题材、风格或项目给片子分组，快速搜索定位，并支持管理多个本地存储目录。
- **舒适顺手，随时导出。** 内置 8 套深浅工作台主题与中英双语界面，分析好的镜头表可一键导出为 CSV 或 JSON，方便整理文档或与团队分享。

## 下载安装

前往 [Cutaway 官网](https://dring.dev/cutaway/zh/) 或 [GitHub Releases](https://github.com/dringz/cutaway/releases) 下载对应平台的桌面安装包，下载即用，无需配置环境，离线也可直接运行。

| 平台 | 安装包 | 状态 |
| --- | --- | --- |
| **Windows (x64)** | 安装版（`.exe`）与便携版（`.exe`） | 已提供 |
| **macOS (Apple Silicon)** | `.dmg` 与 `.zip` | 已提供 |
| **Linux (x64)** | `.AppImage` 与 `.deb` | 可从源码构建 |

想先快速体验再决定下载？可以直接打开 [网页试用版](https://dring.dev/cutaway/web/)（支持桌面端 Chrome / Edge）——同样在浏览器本地运行、无需上传视频，不过性能与格式支持不如桌面端，日常使用仍推荐下载安装。

> [!NOTE]
> **首次运行时的系统安全提示**
> Cutaway 是免费开源项目，目前尚未购买商业代码签名证书。所有源码均在本仓库公开，可自行审查或从源码构建。
> - **Windows**：若系统弹出“Windows 已保护你的电脑”，点击 **更多信息 → 仍要运行** 即可。
> - **macOS**：若系统拦截打开，可在终端运行 `xattr -cr /Applications/Cutaway.app`，或在 **系统设置 → 隐私与安全性** 中允许运行。

## 常用快捷键

| 快捷键 | 功能 |
| --- | --- |
| `Space` | 播放 / 暂停 |
| `[` / `]` | 跳至上一个 / 下一个切点 |
| `←` / `→` | 逐帧前进 / 后退 |
| `C` | 在当前帧添加或移除手动切点 |
| `L` | 循环播放当前镜头 |
| `Ctrl/⌘ + Z` / `Ctrl/⌘ + Shift + Z` | 撤销 / 重做 |
| `1` / `2` / `3` | 切换 工作台 / 故事板 / 监看 视图 |
| `Ctrl/⌘ + B` / `Ctrl/⌘ + Alt + B` | 展开或收起素材库 / 检查器 |
| `Ctrl/⌘ + O` / `Ctrl/⌘ + Shift + O` | 导入视频 / 打开本地文件路径 |
| `Ctrl/⌘ + K` | 打开命令面板 |
| `=` / `-` / `0` 或 `Ctrl + 滚轮` | 放大 / 缩小 / 适应时间轴 |
| `F2` | 重命名当前项目 |
| `?` | 查看全部快捷键 |

## 从源码构建

如果你想参与开发、以本地 Web 服务形式运行，或自行打包安装程序：

### 环境要求

- **Node.js 24+** 与 **pnpm 9+**
- **FFmpeg & FFprobe (LGPL)** — 运行 `pnpm setup` 时自动获取

### 本地运行

```bash
# 1. 安装依赖
pnpm install

# 2. 获取 LGPL 版 FFmpeg 与切点检测模型（含 SHA-256 校验）
pnpm setup

# 3. 启动本地 Web 开发服务（http://localhost:5173）
pnpm dev

# 或以开发模式启动 Electron 桌面端
pnpm dev:electron
```

### 生产构建、打包与测试

```bash
# 构建并运行单端口本地 Web 服务（http://127.0.0.1:3179）
pnpm build && pnpm start

# 打包桌面安装包
pnpm dist:win
pnpm dist:mac
pnpm dist:linux

# 类型检查与测试
pnpm run typecheck
pnpm test
```

<details>
<summary><strong>进阶配置与项目结构</strong></summary>

#### 纯静态浏览器版

Cutaway 也支持构建为纯静态 Web 应用（官方在线托管见 [dring.dev/cutaway/web](https://dring.dev/cutaway/web/)），直接在桌面版 Chrome 或 Edge 浏览器内离线分析（支持 H.264 MP4 与可选 AAC 音轨）：

```bash
# 本地开发或构建静态产物至 web-dist/
pnpm dev:web-static
pnpm build:web-static

# 本机预览、产物校验与浏览器端到端测试
pnpm exec vite preview --mode web-static
node scripts/web-static.mjs check
pnpm test:web-static chrome   # 或 msedge（需安装支持 libx264 的 FFmpeg）
```

- **纯本地处理与存储** — 首次分析时按需加载切点检测模型与 WASM 引擎并离线缓存。分析数据保存在 IndexedDB，派生图片保存在 OPFS；默认仅引用原片，也可选择在浏览器内保留离线副本。
- **静态托管说明** — 可将 `web-dist/` 整体部署在站点根目录或子目录（需通过 HTTPS 访问并包含 `licenses/` 目录）。为 JS 和 WASM 配置标准 MIME（`.wasm` 使用 `application/wasm`），模型压缩包按原字节直出（不额外启用 HTTP `gzip` 编码），对 `index.html`、`sw.js` 与 `engine/manifest.json` 启用重新验证，带哈希的静态资源可长期不可变缓存。

#### 环境变量
- `HF_ENDPOINT` — 自定义 `transnetv2.onnx` 模型下载源（默认自动回退至 `hf-mirror.com`）
- `TRANSNETV2_MODEL_PATH` — 指定本地 `transnetv2.onnx` 文件路径
- `FFMPEG_PATH` / `FFPROBE_PATH` — 指定自定义 FFmpeg / FFprobe 可执行文件
- `CUTAWAY_DATA_DIR`、`PORT`、`HOST`、`CUTAWAY_JOB_CONCURRENCY` — 数据目录、服务监听地址与分析并发数

#### 目录结构
- `shared/` — 共享 TypeScript 类型与镜头/节奏计算逻辑（`types.ts`、`analytics.ts`）
- `server/` — Hono 本地服务、`node:sqlite` 数据层、FFmpeg 媒体流水线与 `onnxruntime-node` TransNetV2 推理
- `client/` — React 19 + Vite + Tailwind v4 + Radix UI 工作台前端
- `electron/` — Electron 桌面壳、Preload 桥接、原生菜单与内置服务生命周期管理
- `scripts/` — 环境准备与打包脚本（`setup-ffmpeg.ts`、`setup-model.ts`、`generate-icons.mjs`、`generate-mac-assets.swift`、`electron-after-pack.mjs`）

</details>

## 开源协议、品牌声明与第三方组件

Cutaway 的源代码采用 [MIT License](./LICENSE) 开源发布。

**Cutaway** 名称、Logo、字标、应用图标及相关品牌视觉资产**不包含在 MIT 开源授权范围内**，保留所有权利（`Copyright © 2026 Dring`）。欢迎基于源码进行 Fork、修改或二次分发，但分发修改版或衍生产品时必须替换为自有名称与图标。完整规则请参阅 [`TRADEMARKS.md`](./TRADEMARKS.md)。

桌面分发包为实现离线开箱即用，内置了未经修改的第三方二进制程序与模型权重，各组件遵循其各自开源协议（完整文本见 [`THIRD-PARTY-NOTICES.txt`](./THIRD-PARTY-NOTICES.txt) 与 [`LICENSES/`](./LICENSES/)）：

- **FFmpeg & FFprobe** — [LGPL-3.0-or-later](./LICENSES/FFmpeg-LGPL-3.0.txt)（动态链接构建，严格禁用 `--enable-gpl` 与 `--enable-nonfree`，以独立子进程方式调用）。对应版本的 FFmpeg 源码压缩包与构建配置在 [Releases 页面](https://github.com/dringz/cutaway/releases)、[ffmpeg.org](https://ffmpeg.org/releases/) 与 [BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds) 提供（macOS LGPL 构建工作流见 [`.github/workflows/build-ffmpeg-lgpl-macos.yml`](./.github/workflows/build-ffmpeg-lgpl-macos.yml)）。用户可自行替换 `resources/bin/` 中的二进制文件或通过 `FFMPEG_PATH` / `FFPROBE_PATH` 覆盖。
- **ONNX Runtime (`onnxruntime-node`)** — [MIT License](./LICENSES/ONNX-Runtime-MIT.txt)（`Copyright (c) Microsoft Corporation`，仅使用 CPU 执行提供程序；打包阶段已移除专有 `DirectML.dll` 与 `dxcompiler.dll`）。详见 [`LICENSES/ONNX-Runtime-ThirdPartyNotices.txt`](./LICENSES/ONNX-Runtime-ThirdPartyNotices.txt)。
- **TransNetV2 (`transnetv2.onnx`)** — [MIT License](./LICENSES/TransNetV2-MIT.txt)（`Copyright (c) 2020 Tomáš Souček`，[`soCzech/TransNetV2`](https://github.com/soCzech/TransNetV2)；ONNX 权重转换自 [`elya5/transnetv2`](https://huggingface.co/elya5/transnetv2)）。
