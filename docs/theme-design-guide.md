# 主题与素材设计规范

本文档定义 FloatPad 的四层毛玻璃视觉结构、主题与壁纸配置契约、外置贴纸几何参数及 WebP 素材压缩规范。

## 四层光学结构

主窗背景自下而上由四个渲染层叠加构成：

1. **系统毛玻璃层**：Windows 平台调用原生 Acrylic/Mica 或可选 `swca-blur`，提供底层桌面虚化。
2. **壁纸与模糊层**：按 `wallpaperTransform` 布局并叠加背景图，独立控制透明度与高斯模糊半径。
3. **色彩遮罩层**：覆盖半透明 `tintColor`，依据 `tintOpacity` 调节透感与文字对比度。
4. **内容前景层**：承载顶栏、编辑器、图片抽屉与弹窗控件。

## 主题数据结构

`ThemeProfile` 定义位于 `src/shared/types.ts`，核心字段如下：

| 参数名 | 类型 | 必填 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `string` | 是 | 唯一主题标识，内置主题位于 `src/shared/presets.ts` |
| `name` | `string` | 是 | 界面显示名称 |
| `builtin` | `boolean` | 是 | 标记是否为内置预设；内置项由代码统一刷新 |
| `colorScheme` | `'light' \| 'dark'` | 是 | 控制明暗配色及 Mermaid 图表主题 |
| `glassMaterial` | `'acrylic' \| 'mica' \| 'none'` | 是 | 系统级模糊材质或纯色底 |
| `accentColor` | `string` | 是 | 强调色，作用于高亮、焦点框与悬浮球光晕 |
| `surfaceColor` | `string` | 是 | 卡片与控件基础表面色 |
| `textColor` | `string` | 是 | 正文主文本颜色 |
| `tintColor` | `string` | 是 | 色彩遮罩层基准色 |
| `tintOpacity` | `number` | 是 | 色彩遮罩层不透明度（`0–1`） |
| `windowOpacity` | `number` | 否 | 聚焦态窗口整体不透明度（`0.45–1`） |
| `wallpaperUrl` | `string` | 是 | 壁纸地址，支持 `floatpad://preset/` 或 `theme-asset/` |
| `wallpaperOpacity` | `number` | 是 | 壁纸图层不透明度（`0–1`） |
| `wallpaperBlurPx` | `number` | 是 | 壁纸高斯模糊半径（`0–64` 像素） |
| `wallpaperTransform` | `WallpaperTransform` | 否 | 壁纸适配、锚点、偏移与边缘融合配置 |
| `sticker` | `StickerConfig` | 是 | 标题栏贴纸、悬浮球头像、空状态图与随机文案 |

## 壁纸布局引擎

`src/shared/wallpaper-style.ts` 提供纯函数 `normalizeWallpaperTransform()` 与 `computeWallpaperRenderStyles()`，由 `WallpaperTransform` 驱动：

| 参数名 | 类型 | 必填 | 说明 |
| :--- | :--- | :--- | :--- |
| `fit` | `'cover' \| 'contain' \| 'fit-height' \| 'fit-width'` | 是 | 4 种缩放适配模式，默认为 `cover` |
| `anchor` | `WallpaperAnchor` | 是 | 9 宫格对齐锚点（`top-left` 至 `bottom-right`），默认 `center` |
| `scale` | `number` | 是 | 附加缩放倍率，钳制范围 `0.5–2.0` |
| `offsetX` | `number` | 是 | 水平百分比偏移，钳制范围 `-50–50` |
| `offsetY` | `number` | 是 | 垂直百分比偏移，钳制范围 `-50–50` |
| `edgeMode` | `'none' \| 'feather' \| 'reading-fade' \| 'blur-fill'` | 是 | 4 种边缘过渡模式，默认 `none` |
| `edgeStrength` | `number` | 是 | 边缘融合强度，钳制范围 `0–1`，默认 `0.45` |

### 边缘过渡行为

- `none`：直接按适配参数显示原图。
- `feather`：生成水平与垂直双线性渐隐交集遮罩，柔化四边硬边界。
- `reading-fade`：依据 `anchor` 方向生成渐隐遮罩；右侧锚点从左向右淡入，左侧锚点从右向左淡入，上下锚点反向渐隐，`center` 锚点切换为径向聚光遮罩，保障正文阅读区清爽。
- `blur-fill`：在主图下方铺设放大 `112%`、`blur(20px) saturate(1.15)` 的铺满虚化底图，并按 `edgeStrength` 叠加四边羽化。

当 `fit` 为 `cover` 且 `wallpaperBlurPx > 0` 时，渲染引擎自动施加微量放大溢边，避免模糊后出现透明或亮色边缘光晕。

## 交互预览与透视主窗

主题工坊主体已拆分为可内嵌组件 `ThemeStudioPanel`（位于 `src/renderer/main/components/ThemeStudioModal.tsx`），并合并至设置弹窗的**外观** Tab（与**回收站**、**设置**、**备份**并列，顶栏不再保留独立调色盘按钮）。**失焦保持毛玻璃**与**失焦自动半透**统一收口至**外观** Tab，避免重复配置。

1. 修改参数时，通过 `previewThemeDraft` IPC 通道向主窗与 `topper` 窗同步临时草稿，不修改已落盘配置。
2. 处于**外观** Tab 时，弹窗顶栏右上角显示**透视主窗**按钮；单击后折叠遮罩与弹窗本体为顶部控制条，同时保持面板挂载以保留未保存草稿，可直接检视主编辑区可读性与贴纸位置。
3. 在透视状态下按 `Esc` 或 `Space`，或单击控制条与空白遮罩区域，即可恢复外观编辑界面。
4. 确认效果后单击**保存修改**写入 `themes.json`；切换离开**外观** Tab 或关闭弹窗时，自动清空未保存草稿预览态。

## 双字体与排版联动

**设置** Tab 的「字体与排版」分区提供两组独立字体配置，并同步应用于主窗与独立贴图对照窗：

- **正文字体（`editorFontFamily`）**：作用于纯文本编辑模式（折叠 Markdown 工具栏时自动取消等宽字体）、Markdown 渲染正文与界面文字。
- **代码字体（`monoFontFamily`）**：作用于 Markdown 源码编辑模式、代码块与行内代码。
- 两组配置均提供精选预设芯片、Windows 本机已安装字体下拉（按需枚举）、手动输入框、一键恢复默认与实时示例预览条，并自动拼接默认中英文回退栈以防缺字。

## 外置贴纸几何约束

角色探头贴纸通过独立的 `topper` 透明穿透窗渲染，避免被主窗标题栏边界裁剪：

- 窗口高度固定为 `TOPPER_HEIGHT = 250` 像素。
- 窗口底边与主窗顶边重叠 `TOPPER_OVERLAP_PX = 14` 像素，使角色手臂与边缘自然贴合窗框。
- 建议素材尺寸为 `542×400` 像素的透明通道 WebP（参考内置 `kiu_peek.webp`）。
- 可在主题 `sticker` 字段内通过 `headerScale`、`headerOffsetX` 与 `headerOffsetY` 微调缩放与对齐位置。

## 素材压缩规范

内置预设素材存放于 `resources/presets/<theme-folder>/`，统一采用 WebP 格式以兼顾画质与体积。

### 内置素材规格参考

| 文件名 | 尺寸 | 体积 | 用途 |
| :--- | :--- | :--- | :--- |
| `kiu_badge.webp` | `154×160` | `11.7 KB` | 悬浮球圆形头像 |
| `kiu_peek.webp` | `542×400` | `44.9 KB` | 主窗顶部外置探头贴纸 |
| `kiu_empty_img.webp` | `368×260` | `24.1 KB` | 剪贴板抽屉空状态插画 |
| `kiu_banner_day.webp` | `1424×800` | `65.9 KB` | 晴空奶白主题壁纸 |
| `kiu_banner_night.webp` | `1424×800` | `57.8 KB` | 深夜便利店主题壁纸 |

### 压缩脚本示例

使用 Python Pillow 执行透明通道保留压缩（推荐 `quality=90, method=6`）：

```python
from pathlib import Path
from PIL import Image

src = Path("input.png")
dst = Path("resources/presets/my-theme/banner.webp")
dst.parent.mkdir(parents=True, exist_ok=True)

with Image.open(src) as im:
    im.convert("RGBA").save(dst, format="WEBP", quality=90, method=6, exact=False)
```

批量处理旧版贴纸与生成应用图标可参考 `scripts/prepare_presets.py`。

## 新增内置主题

1. 将压缩后的 WebP 素材放入 `resources/presets/<theme-id>/`。
2. 在 `src/shared/presets.ts` 的 `BUILTIN_THEMES` 数组追加完整 `ThemeProfile` 对象，设置 `builtin: true`，素材地址使用 `floatpad://preset/<theme-id>/<file>.webp`。
3. 如需壁纸定位或边缘融合，显式填写 `wallpaperTransform` 字段。
4. 运行 `pnpm run typecheck` 与 `pnpm test`，重启应用即可生效。

> [!NOTE]
> `src/main/storage.ts` 在读取主题列表时，会自动以 `BUILTIN_THEMES` 最新定义刷新所有 `builtin: true` 条目；用户保存或导入的 `builtin: false` 自定义主题保留在 `data/themes.json` 中不受覆盖。若尝试保存与内置项同 `id` 的修改，存储层会自动生成 `custom-<8位随机>` 标识。

## 导入导出格式

主题导出文件为标准 UTF-8 编码 `JSON`，结构与 `ThemeProfile` 一致。导出时保留颜色、材质、壁纸变换与贴纸参数。

导入逻辑在 `src/main/storage.ts` 中执行规范化校验：

- 自动将 `builtin` 重置为 `false`，避免覆盖内置预设。
- 通过 `normalizeWallpaperTransform()` 钳制非法数值与枚举，缺失字段自动回退默认值。
- 若主题依赖自定义本地图片，导入后需在主题工坊重新选取素材或确认对应 `theme-asset/` 文件存在。
