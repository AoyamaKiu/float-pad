# FloatPad 系统架构与维护指南

本文档面向后续维护者与协作 AI，梳理 FloatPad 的技术栈、多窗口模型、本地协议、存储安全、Windows 光学背景机制及构建打包约束。

## 技术栈总览

| 分层 | 组件与版本 | 用途说明 |
| :--- | :--- | :--- |
| 桌面运行时 | `Electron 35.7.5` | 主进程调度、多窗口管理、系统托盘与原生协议 |
| 界面框架 | `React 19`、`TypeScript 5.8` | 渲染进程组件树与严格类型约束 |
| 构建与测试 | `electron-vite 3`、`Vite 6`、`Vitest 3` | 多入口打包、热重载与单元测试 |
| 编辑器核心 | `CodeMirror 6`、`markdown-it` | 源码编辑、语法高亮、按需预览与扩展接口 |
| 按需渲染 | `KaTeX`（含 `mhchem`）、`Mermaid` | 文档含公式、化学式或图表时按扩展开关动态导入 |
| 状态管理 | `Zustand 5` | 主窗口界面状态与持久化同步 |
| 归档与原生调用 | `fflate`、`koffi 3.5` | ZIP 备份归档、Win32 DWM/SWCA FFI（外部函数接口） |

## 四窗口架构

主进程 `src/main/window-manager.ts` 统一托管四类 `BrowserWindow`，渲染入口位于 `src/renderer/`：

| 窗口标识 | 渲染入口 | 尺寸与形态 | 职责与交互特征 |
| :--- | :--- | :--- | :--- |
| `main` | `index.html` | 默认 `780×620`，最小 `360×360` | 主编辑窗，承载两层顶栏、CodeMirror 6、抽屉与设置弹窗 |
| `ball` | `ball.html` | `104×104`（可见球体 `56×56`） | 透明悬浮球，四周留 `24px` 阴影缓冲，贴边半隐藏并支持悬停滑出 |
| `pin` | `pin.html` | 动态窗口池，最小 `160×100` | 独立图文贴图对照窗，支持缩放平移、不透明度与鼠标穿透 |
| `topper` | `topper.html` | 高度 `250px`，下沿重叠 `14px` | 隶属主窗的穿透叠层窗，渲染探头角色贴纸，随主窗同步显隐与移动 |

悬浮球贴边停靠时，窗口露出 `BALL_PEEK_VISIBLE`（`52px`，含 `24px` 阴影缓冲与半个可见球体）。拖拽与点击通过 `5px` 位移阈值区分。

### 窗口尺寸预设

`src/shared/presets.ts` 定义三档预设 `WINDOW_SIZE_PRESETS`：`compact`（`380×560`）、`standard`（`780×620`）与 `wide`（`1080×720`）。

- `computeWindowPresetBounds()` 按纯函数逻辑保持主窗中心锚点，并将结果钳制在所在显示器 `workArea` 边界内。
- `WindowManager.applyWindowSizePreset()` 若检测到主窗处于最大化状态，先执行 `unmaximize`，随后同步 `restingMainBounds`、`syncTopperWindow()`、落盘 `settings.mainBounds` 并广播 `state-sync`。
- 渲染层在下侧栏（剪贴板图片抽屉底栏）最右侧提供小图标入口，单击后通过 `createPortal` 向上展开带真实长宽比 SVG 矢量图的「应用窗口预设」弹出菜单，作为一次性应用模板动作触发尺寸调整。

### 悬浮球贴边平滑过渡

悬浮球位移由独立 `ballSlideTimer`（`150ms` `easeOutCubic` 缓动，配合 `ballSlideSeq` 防止并发覆盖）驱动：

- 拖拽过程调用 `moveBall(x, y)` 保持直接跟手，无缓动滞后。
- 松手时调用 `finishBallDrag(x, y)`，靠近屏幕左右边缘（`BALL_DOCK_THRESHOLD`）则平滑滑向贴边停靠位，并防抖落盘 `ballPosition`。
- 悬停滑出与移出缩回（`setBallHover`）以及探头展开与定时回缩（`triggerDockedPeekOut`）均复用同一平滑滑动机制，并在销毁、展开或重定位路径统一清理定时器。

## 自定义协议机制

`src/main/protocol.ts` 在 `app.whenReady()` 之前注册特权协议 `floatpad://`，并在主进程内以 Node.js `Readable` 流式输出本地文件：

- `floatpad://media/<id>`：映射 `data/media/` 下的原始图片文件。
- `floatpad://thumb/<id>`：映射 `data/thumbs/` 下的缩略图（最大边 `260px`）。
- `floatpad://preset/<path>`：解析开发环境与打包后的 `resources/presets/` 内置素材。
- `floatpad://theme-asset/<path>`：读取 `data/theme-assets/` 下的用户自定义壁纸与贴纸。

安全约束如下：

- 仅放行 `media`、`thumb`、`preset`、`theme-asset` 四个宿主名。
- 对路径分段执行最多 3 轮解码，拒绝反斜杠、空字节、冒号及嵌套编码。
- 使用 `isPathInsideBase()` 校验规范化路径边界，拦截路径穿越请求。

## 存储安全与媒体去重

`src/main/storage.ts` 维护便携目录结构，默认使用程序同级 `data/`；若设置环境变量 `FLOATPAD_DATA_DIR`，则优先使用指定路径。

- **原子 JSON 写入**：所有索引与配置（`notes.json`、`trash.json`、`snapshots.json`、`media.json`、`themes.json`、`settings.json`）先写临时文件再重试重命名，降低进程异常退出时的损坏风险。
- **SHA-256 媒体去重**：导入图片前计算字节摘要；哈希已存在时直接复用既有条目并跳过落盘。
- **正文引用保护**：扫描笔记正文中的 `floatpad://media/<id>` 引用，自动填充 `referencedInNotes`；被引用图片在单删或批量清理时受保护。
- **内置主题刷新**：读取主题列表时，以 `src/shared/presets.ts` 中的最新定义覆盖 `builtin: true` 项，同时完整保留用户自定义主题（`builtin: false`）。
- **备份与恢复**：借助 `fflate` 将笔记、快照、设置、自定义主题与媒体文件打包为 ZIP，支持跨机导入还原。

## 光学背景与无闪烁转场

Windows 光学背景逻辑集中在 `src/main/win32-backdrop.ts` 与 `src/main/window-manager.ts`，关键结论经 Windows 11 26H2（Build 26300）实测确认：

- **原生材质路径**：默认模式 `native` 调用 Electron `setBackgroundMaterial` 启用系统 Acrylic 或 Mica 材质，保留原生圆角、阴影与缩放手感。
- **失焦模糊路径**：模式 `swca-blur` 通过 `koffi` 惰性加载 `user32.dll` 与 `dwmapi.dll`，调用 SWCA（`SetWindowCompositionAttribute`，`WCA_ACCENT_POLICY = 19`）设置 `ACCENT_ENABLE_BLURBEHIND (3)`、`AccentFlags = 0`、`GradientColor = 0`。失焦与拖动期间可维持实时模糊。
- **SWCA 亚克力禁用原因**：Build 26300 上 `ACCENT_ENABLE_ACRYLICBLURBEHIND (4)` 配合 `AccentFlags = 2` 会出现异常，浅色蒙版褪为纯白、深色蒙版退化为平面灰块。界面仅暴露 `native` 与 `swca-blur` 两种选项。
- **自动降透明度兜底**：`unfocusedOpacity`（范围 `0.45–1`）在主窗失焦时与 `theme.windowOpacity` 取较小值，兼容原生材质失焦退回纯色时的通透感需求。
- **常驻 HWND 隐身停放与锁步弹性弹出**：对主窗与 `topper` 窗均调用 `DWMWA_TRANSITIONS_FORCEDISABLED (3)` 关闭系统淡入淡出，并由 `panelPhase` 状态机（`visible` / `collapsing` / `parked` / `expanding`）统一调度收放。主窗首次显示后不再反复调用 `hide()`/`show()`，消除 Win11 26H2 白框与 200ms 缩放双闪：
  - 收起时在非最大化下以 `BeginDeferWindowPos` 锁步位移，约 `125ms`（`easeInCubic`）将 `main` 与可见 `topper` 朝悬浮球方向轻滑 `26px` 并同步淡出至 `0.02` 透明度（约 `65ms` 弹出悬浮球并触发到达光晕），随后施加 Win32 `DWMWA_CLOAK (13)` 隐身停放并隔离鼠标/任务栏/焦点；在 Cloak 隐身态下静默归位 `restBounds` 并广播 `panel-parked`，令渲染层内层提前进入微缩预备态（主窗内层 `scale(0.965) translateY(6px)`、`topper` 外层包裹 `scale(0.93) translateY(6px)`，不缩放 `.fp-root`）。
  - 呼出时在 `DWMWA_CLOAK` 隐身态下预摆至悬浮球方向 `24px` 偏移起点、恢复交互与任务栏并执行单次 `focus()`；同一同步 tick 内解除 `main` 与 `topper` 的 Cloak、隐藏悬浮球并广播 `panel-expand` 触发渲染层弹性展开（主窗 `175ms`、`topper` `185ms`，结束后清除 `transform` 类），同时以 `BeginDeferWindowPos` 约 `160ms` 锁步轻弹归位 `restBounds` 并淡入至目标透明度；收放中途被打断时可从当前实时位置与透明度无缝反向过渡。
  - 全生命周期（首次显示、重置位置、重建窗口、退出应用等）均确保取消定时器、解除 Cloak 并广播 `panel-visible` 清理缩放状态，避免窗口滞留隐身或微缩态。

## 系统字体枚举

`src/main/fonts.ts` 在 Windows 下通过 `execFile('reg.exe', ['query', ...])` 只读枚举本机已安装字体，避免引入原生编译依赖：

- 查询 `HKLM` 与 `HKCU` 的 `Software\Microsoft\Windows NT\CurrentVersion\Fonts`，设置 `2500ms` 超时、进程级结果缓存与并发请求去重。
- 兼容 UTF-8 与 GBK 解码，去除 `(TrueType)`/`(OpenType)` 等后缀，按 `&` 拆分多字体项，过滤 `@` 竖排字体与乱码字符，最终去重排序。
- 非 Windows 平台或查询异常时安全返回空数组 `[]`。
- 渲染层通过 `FONTS_LIST_SYSTEM`（`window.floatpad.listSystemFonts()`）在打开「设置」Tab 时按需加载，并将自定义字体前置拼接默认中英文回退栈写入 `--fp-font-sans` 与 `--fp-font-mono`。

## 原生启动器与打包流程

Windows 免安装目录打包依赖三步流水线（`pnpm run build:win`）：

1. 执行 `electron-vite build` 输出前后端代码至 `out/`。
2. 执行 `electron-builder --win --dir` 生成 `release/win-unpacked/`。
3. 执行 `scripts/build-win-launcher.mjs`，将原 Electron 二进制重命名为 `FloatPadCore.exe`，并使用系统内置 `csc.exe` 编译零参数启动器 `FloatPad.exe`。

`FloatPad.exe` 自动注入 `--no-sandbox` 与便携目录 `--user-data-dir=<baseDir>\data\chromium-profile`，双击即可启动，同时透传外部附加参数。

> [!IMPORTANT]
> `electron-builder.yml` 指定 `electronDist: node_modules/electron/dist`，打包时须保持该目录完整。同时已配置 `asarUnpack` 解包 `koffi` 与 `@koromix` 原生模块，避免运行时 FFI 加载失败。

## 新会话维护核查清单

新开 AI 或人工维护会话前，建议依次确认以下事项：

1. 阅读本文件及 `src/shared/types.ts`、`src/shared/ipc-channels.ts` 掌握共享契约。
2. 执行 `pnpm run typecheck` 与 `pnpm test` 确认当前基线通过。
3. 涉及 Windows 视觉或窗口行为改动时，核对 `win32-backdrop.ts` 中的 Build 26300 实测约束注释。
4. 涉及主题结构调整时，同步更新 `docs/theme-design-guide.md` 与 `tests/wallpaper.test.ts`。
5. 若本机存在未纳入版本控制的 `docs/private/local-env.md`，按其中记录确认本机路径与环境限制。
