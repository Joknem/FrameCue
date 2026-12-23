<p align="center">
  <img src="src/assets/mark.svg" width="80" height="80" alt="FrameCue">
</p>

<h1 align="center">FrameCue · 片语</h1>

<p align="center">本地选片、RAW 显影与非破坏性调色<br>
A local-first RAW photo editor for Windows and macOS.</p>

<p align="center">
  <a href="#快速开始">快速开始</a> ·
  <a href="#修第一张照片">修第一张照片</a> ·
  <a href="#编辑记录和隐私">编辑记录和隐私</a> ·
  <a href="#构建与测试">构建与测试</a> ·
  <a href="#路线图">路线图</a>
</p>

![FrameCue 片语，照片编辑、连续调整面板和风格预览](docs/FrameCue.jpg)

> **开发分支 · v0.3.0-beta.1**　[工作区、R8 快速预览与调色指南](docs/v0.3.md)。色彩和细节记录需要 alpha.2 或更高版本。需要 v0.2 源码时请切换到 [v0.2.0 标签](https://github.com/Joknem/FrameCue/tree/v0.2.0)。

**v0.2.0 基线** · Windows x64 已实测 · macOS 待实机验证 · 可在浏览器离线运行

FrameCue 从佳能 EOS R8 的 RAW + JPEG 工作流出发。打开照片文件夹，先在图库里挑选、比较照片，再用滑块或一句中文调整光线和色彩，最后导出副本。无需建立图库、注册账号或上传原片。

## 快速开始

安装 Node.js 24 和 npm，克隆仓库后启动 Web 版。

```sh
git clone https://github.com/Joknem/FrameCue.git
cd FrameCue
npm ci
npm run dev
```

打开终端显示的地址即可用示例照片试修。想在断网时使用，可执行 `npm run build`，再直接打开生成的 `dist/index.html`。这个单文件包含界面、示例和 RAW 解码器。

需要把编辑记录自动写到照片旁边时，请[运行桌面版](#构建与测试)。

## 修第一张照片

1. **选片**　点击「文件夹」读取照片和子目录，或用「打开」选择文件。打开文件夹或多张照片会进入图库。单击选中，按空格快速预览，按 `C` 并排比较，双击或按回车编辑。同目录中主文件名相同、拍摄时间匹配且配对唯一的 RAW 和 JPEG 共用一格。缺少时间或匹配不明确时分开显示。
2. **比较**　按 `J` 看配对的相机直出，再按一次回到编辑。按 `Y` 拖动分界线，比较默认显影和当前调整。两种对照分别回答「相机拍出来是什么样」和「我改了什么」。
3. **调色**　可先点击「自动优化」获得亮度建议。左右拖动滑块或参数名，按住 Shift 精调。在数值上滚动可微调，点击数值直接输入，双击滑轨复位。也可以打开「片语助手」输入「提亮暗部，保留高光」「稍微暖一点」或「黑白，高对比」。回车后先应用「自然」，可以点选「柔和」或「浓郁」预览不同强度。指令由本地规则解析，结果可以撤销。当前版本没有接入 AI 模型。
4. **分色**　在「HSL 分色」点滴管，再点画面中的天空。选中的色系可以单独调整色相、饱和度和明度。下方色轮分别为阴影、中间调和高光着色。需要微调反差时用「曲线」，检查纹理时按空格，再到「细节」中修改清晰度和锐化。
5. **构图与导出**　在「裁剪」中调整比例、取景位置、旋转和镜像。导出 JPEG 或 PNG 副本，可选长边和 JPEG 画质，默认使用裁剪后的完整尺寸。

右侧调整面板可以换边。竖图、横图均在可用区域内完整显示，展开参数组不会移动画面。按 `F` 隐藏工具，按 `G` 切换底部胶片栏。按 `Esc` 退出临时工具或回到图库，保留筛选和选片位置。

![竖幅示例，照片与右侧面板、底部风格栏分开显示](docs/FrameCue-portrait.jpg)

<details>
<summary>查看浅色模式和分屏对比</summary>

![浅色工作区，拖动中间的分界线查看调整前后差异](docs/FrameCue-light.jpg)

</details>

### 快捷键

| 操作 | macOS | Windows |
| --- | --- | --- |
| 打开照片 / 文件夹 | ⌘ O / ⌘ ⇧ O | Ctrl O / Ctrl Shift O |
| 保存编辑记录副本 | ⌘ S | Ctrl S |
| 撤销 / 重做 | ⌘ Z / ⌘ ⇧ Z | Ctrl Z / Ctrl Shift Z |
| 导出照片 | ⌘ E | Ctrl E |
| 上一张 / 下一张 | ← / → | ← / → |
| 星级 / 清星 | 1–5 / 0 | 1–5 / 0 |
| 精选 / 淘汰 | P / X | P / X |
| 相机直出 / 分屏 | J / Y | J / Y |
| 阴影与高光剪切提示 | W | W |
| 图库快速预览 / 对比 / 网格 | 空格 / C / G | 空格 / C / G |
| 开始编辑 / 返回图库 | Enter / Esc | Enter / Esc |
| 编辑时显示或隐藏胶片栏 | G | G |
| 复制 / 粘贴调色，保留构图 | ⌘ C / ⌘ V | Ctrl C / Ctrl V |
| 专注 / 放大检查 | F / 空格 | F / 空格 |

再次按旗标键可取消标记。淘汰只做标记，不会删除照片。

## 编辑记录和隐私

| 打开方式 | 调整、星级和旗标保存在何处 |
| --- | --- |
| 桌面版「文件夹」 | 首次修改后写入原片旁的 `照片名.CR3.framecue.json`，同时保留本机记录。只浏览不会创建随片文件。 |
| 桌面版「打开」、拖放或 Web 版 | 自动保存在当前应用或浏览器的本地存储中。换设备、改名或清空缓存前，请从文件名菜单另存记录。 |

- **试用新版前**　旧版无法读取新增的参数。还需要用 v0.2 打开同一份记录时，请先备份已有随片文件，或通过「打开」试用，保留原来的随片文件。
- 跨设备时把原片和随片记录一起复制，再用「文件夹」打开。目录只读或记录有冲突时点击顶部文件名查看保存状态，必要时手动另存。
- 原片只读。随片记录包含文件名、尺寸、调整参数和选片信息，不包含照片像素。分享记录前请检查文件名。导出副本不复制原片 EXIF。
- 反馈问题时请优先提供复现步骤、相机型号和文件格式。请勿将私人照片、随片记录、含位置或本机目录的截图放入提交或公开 Issue。

## 格式与显影

| 项目 | 当前开发版 |
| --- | --- |
| RAW | 重点验证 Canon EOS R8 的 CR3 RAW 和 C-RAW。也可尝试 CR2、DNG、ARW、NEF、RAF、ORF、RW2，具体取决于机型和压缩方式。 |
| 普通照片 | JPEG、PNG、WebP。透明区域铺白。 |
| 中间数据 | RAW 使用相机白平衡、16 位线性 RGB，关闭解码器自动增亮。预览和导出共享调色算法。 |
| 输出 | 8 位 SDR，目标为 sRGB。暂未显式嵌入 ICC，未提供 Display P3、HDR 审色或镜头校正。 |
| 容量 | 单张上限 200 MB、5000 万像素，预览长边最多 1680 像素。全分辨率操作还受设备内存与画布限制。 |

**打开时画面会变一次？** 受支持的 EOS R8 CR3 会先显示相机预览，再切换到可编辑的 16 位 RAW 预览。稍作停留后会在后台准备完整分辨率。快速切图会取消上一张的解码。放大和导出使用完整像素，首次操作可能仍需等待。

**为什么 CR3 和相机直出仍有差别？** FrameCue 在 EOS R8 上参考内嵌 JPEG 估算全局明暗曲线，缺少可用预览时使用 R8 基础曲线。显影不依赖外部同名 JPEG。照片风格、局部优化和降噪处理仍可能与相机不同。点击顶部文件名可查看当前显影方式。

## 构建与测试

界面使用 React、TypeScript 和 Vite，桌面外壳使用 Tauri 2。独立 Web Worker 运行 [LibRaw WebAssembly](https://github.com/garbarok/libraw-wasm-nothread)。Rust 负责桌面端随片记录的安全写入。

在 `npm ci` 后，按 [Tauri 平台要求](https://v2.tauri.app/start/prerequisites/) 安装 Rust 和系统工具。启动桌面开发模式前，请先关闭已在运行的独立 Vite 服务。

```sh
npm run tauri -- dev
```

| 命令 | 用途 |
| --- | --- |
| `npm test` | 测试配对、编辑记录、几何变换、显影和调色 |
| `npm run build` | 类型检查并生成离线 Web 版 |
| `cargo test --locked --manifest-path src-tauri/Cargo.toml` | 在 Web 构建后验证随片记录的写入保护 |
| `npm run tauri -- build` | 在当前平台构建桌面程序 |
| `npm run release:win` | 打包已构建的 Windows x64 便携版，校验成功后清理旧版 |
| `npm run format` | 格式化前端和测试代码 |

**Windows 本地发布**　用 PowerShell 7.4 或更新版本，在 Web 和桌面构建通过测试后执行 `npm run release:win`。默认读取 `x86_64-pc-windows-gnu` 目标的 release 构建。显式构建 MSVC 目标时使用 `npm run release:win -- -Target x86_64-pc-windows-msvc`。

脚本核对版本、程序、运行库、ZIP 和离线网页后，清理 `release/` 中可识别的旧版便携目录、ZIP 和 HTML，以及对应编译目录中的旧版 FrameCue 可执行文件。含额外文件的便携目录会保留。校验失败会停止清理。已有完整发布包时，可用 `npm run release:win -- -Preview` 查看待清理清单。

[持续集成](.github/workflows/check.yml) 在 Windows 和 macOS 上运行检查。维护者也可以手动触发 [macOS 预览构建](.github/workflows/mac-preview.yml) 生成通用应用归档。此流程未配置签名和公证。

升级解码器前请检查 [Embind 构建适配](build-libraw.ts)。当前固定版本的两个动态绑定在构建时替换为静态函数，以便在桌面内容安全策略下运行。建议在桌面端复测 [公开 RAW 样片与显影基线](docs/FrameCue-v0.1.md)。

## 路线图

- **v0.2 · 选片工作流**　文件夹浏览、胶片条、RAW 与 JPEG 配对、标记和自动保存。
- **v0.3 · 图库与显影**　已提供快速选片、双图对比、自动优化、调色复制、曲线、HSL 分色、分级、清晰度、锐化和暗角。后续验证 ICC 输出、跨屏预览和原生解码性能。
- **后续版本**　可选的视觉模型建议、批量处理和自定义预设。基础编辑保持离线可用。

## 致谢与许可

示例和截图中的照片是 Luca Bravo 的 [Boathouse on a mountain lake](https://unsplash.com/photos/zAjdgNXsMeg)，[Wikimedia Commons 标注为 CC0](https://commons.wikimedia.org/wiki/File:Boathouse_on_a_mountain_lake_(Unsplash).jpg)。工作流参考 [Lumen RAW](https://github.com/hety0211/lumen-raw)。

[第三方组件和素材](docs/THIRD_PARTY_NOTICES.txt) 保留各自许可。FrameCue 自身的开源许可证尚待维护者选定。
