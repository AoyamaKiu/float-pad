# 二期演进路线与扩展切入点

本文档整理 FloatPad 当前架构预留的扩展接缝、二期候选功能方向、开发约定及发布前核查清单。

## 架构扩展切入点

| 扩展点 | 对应位置 | 可承载能力 |
| :--- | :--- | :--- |
| IPC 通道契约 | `src/shared/ipc-channels.ts`、`src/preload/index.ts` | 新增主渲染双向能力、系统能力桥接与事件广播 |
| 编辑器扩展层 | `src/renderer/main/editor/ide-extensions.ts`、`ide-completions.ts` | 追加 CodeMirror 6 插件、快捷指令、空模板片段与语言补全 |
| 格式与 IDE 扩展注册表 | `src/renderer/main/editor/extensions/registry.ts`、`settings.enabledExtensions` | 管理内置扩展元数据、动态补全源与 KaTeX 插件按需加载 |
| 主题配置模型 | `src/shared/types.ts`、`src/shared/presets.ts` | 扩展排版参数、字体栈、动画偏好或新光学滤镜 |
| 贴图对照载荷 | `src/shared/types.ts`（`PinCardPayload`）、`src/renderer/pin/` | 支持新贴图类型、标注图层或固定布局预设 |
| 存储迁移逻辑 | `src/main/storage.ts` | 增量字段默认值补全、索引版本升级与历史数据兼容 |

## 二期候选方向

以下方向按功能边界独立拆分，可依据实际使用频率逐步推进：

### 检索与组织增强

- **多笔记全文检索**：在主进程或渲染索引层建立轻量倒排/正则检索，支持标题与正文高亮定位。
- **标签与筛选**：为 `NoteItem` 扩展可选 `tags` 字段，配合顶部或侧边快捷筛选快速收敛草稿。

### 导出与文本加工

- **多格式文档导出**：复用 `markdown-it` 与 KaTeX/Mermaid 渲染管线，增加独立 HTML 与 PDF 打印导出。
- **自定义文本片段库**：支持维护常用 Markdown 模板与提示词片段，并通过 CodeMirror 补全菜单一键插入。

### 剪贴板与多屏体验

- **纯文本剪贴板历史**：在 `ClipboardService` 中增加可控上限的文本历史队列，与图片去重池隔离存储。
- **多显示器停靠优化**：针对跨 DPI 与非矩形屏幕排列，细化悬浮球贴边吸附与主窗恢复边界钳制。

### 多格式文本与外部 IDE 扩展生态

当前已落地可扩展注册表地基（`registry.ts`）与首发内置扩展 `mhchem`（化学方程式 `\ce{...}`、物理量单位 `\pu{...}` 与 `/chem` 模板）。二期可在此基础上推进以下能力：

- **多格式文本语法扩展**：接入 YAML、TOML、CSV 等结构化文本解析与高亮，并按扩展开关动态加载。
- **专业格式与图表扩展**：支持挂载更多数学、乐谱或专业标记语言渲染插件与对应空模板补全。
- **自定义语法与脚本挂载**：开放受限的自定义补全模板、代码片段与本地清洗脚本入口，支持在用户数据目录按需启用。

### 脚本与自动化

- **导出与清洗钩子**：定义受限的导出/文本清洗钩子接口，与编辑器扩展注册表解耦协同。

## 开发约定

- **保持共享契约先行**：涉及跨进程改动时，先更新 `src/shared/types.ts` 与 `src/shared/ipc-channels.ts`，再实现主进程与渲染层。
- **隔离内置与用户数据**：内置预设调整仅修改 `src/shared/presets.ts` 与 `resources/presets/`，禁止向仓库提交运行时 `data/`。
- **维持纯函数可测性**：路径校验、壁纸样式计算、文本清洗与 WIN32 颜色转换等核心逻辑保持无副作用，便于 Vitest 独立覆盖。
- **守住文档与代码同步**：新增窗口、协议或配置字段时，同步更新 `docs/architecture.md` 或 `docs/theme-design-guide.md`。

## 验证核查清单

合并改动或打绿色分发包前，按顺序完成以下核查：

1. **类型检查**：执行 `pnpm run typecheck`，确保 `tsconfig.node.json` 与 `tsconfig.web.json` 零错误。
2. **单元测试**：执行 `pnpm test`，确认 `tests/` 下全部测试文件通过（当前基线为 `7` 个测试文件、`64` 条用例）。
3. **目录版打包**：执行 `pnpm run build:win`，确认 `release\win-unpacked\FloatPad.exe` 与 `FloatPadCore.exe` 均已更新且 `resources/presets/` 完整拷贝。
4. **零参数启动冒烟**：直接双击或无参启动 `release\win-unpacked\FloatPad.exe`，核实主窗正常显示、悬浮球可收起展开、主题切换与 `topper` 贴纸位置正常。
5. **仓库洁净检查**：执行 `git status --short`，确认未误纳入 `data/`、`release/` 或 `docs/private/` 内容。
