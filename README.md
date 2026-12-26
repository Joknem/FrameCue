<p align="center">
  <img src="src/assets/mark.svg" width="80" height="80" alt="FrameCue">
</p>

<h1 align="center">FrameCue · 片语</h1>

<p align="center">
  在本地挑选、显影和调整 RAW 照片<br>
  A local-first RAW photo editor for Windows and macOS.
</p>

<p align="center">
  <strong>v0.4.0-beta.2</strong> · Windows x64 已实测 · macOS 待实机验证 · Web 版可离线使用
</p>

<p align="center">
  <a href="#快速开始">快速开始</a> ·
  <a href="#从选片到导出">从选片到导出</a> ·
  <a href="#片语助手">片语助手</a> ·
  <a href="#快捷键">快捷键</a> ·
  <a href="#编辑记录和隐私">编辑记录和隐私</a> ·
  <a href="#构建与测试">构建与测试</a>
</p>

![FrameCue 深色编辑工作区，示例照片右侧是直方图和调整面板，底部是风格预览](docs/FrameCue.jpg)

FrameCue 从佳能 EOS R8 的 RAW + JPEG 拍摄习惯出发。拍完一组连拍，打开文件夹就能并排挑片，筛出喜欢的照片，再把一张的调色复制给同一场景的其他照片。原片保留在原处，调整单独保存。无需注册账号或上传照片。

**按 `A`，试三种调色方向。** 片语助手默认在本机估算曝光和白平衡，也能使用你配置的视觉模型。每个方案都可以调强度、逐项取舍，确认应用后才写入编辑记录。图库和胶片栏只绘制视口附近的照片，支持的 R8 RAW 会等到放大或导出时再解码全尺寸。

[新版使用指南](docs/v0.4.md) · [选片与调色](docs/v0.3.md) · [构建检查](https://github.com/Joknem/FrameCue/actions/workflows/check.yml)

## 快速开始

### 用示例照片试修

安装 Node.js 24 和 npm，运行下列命令启动 Web 版。

```sh
git clone https://github.com/Joknem/FrameCue.git
cd FrameCue
npm ci
npm run dev
```

打开终端显示的地址。内置湖景样片可以直接调整，试着拖动「高光」，再按 `Y` 比较山顶和云层的变化。

| 使用方式 | 在项目目录中运行 | 使用场景 |
| --- | --- | --- |
| Web 开发版 | `npm run dev` | 试用示例或打开本机照片 |
| 离线单文件 | `npm run build` | 双击生成的 `dist/index.html`，界面、示例和 RAW 解码器都已内嵌 |
| 桌面开发版 | `npm run tauri -- dev` | 通过「文件夹」打开照片，自动保存随片记录。需先完成[桌面构建准备](#构建与测试) |

> **从 v0.2 升级**　若还要回到旧版，请先备份已有的 `.framecue.json` 文件。初次体验建议用「打开」选择文件，这样调整只保存在本机。详见[记录兼容性](docs/v0.3.md#记录兼容性)。

## 从选片到导出

### 1. 从一组连拍里挑出几张

打开文件夹或多张照片进入图库，单独打开一张则直接进入编辑。同目录中主文件名相同、拍摄时间匹配且配对唯一的 RAW 和 JPEG 共用一格。信息不足时分开显示，避免误配。超过 100 个文件时，未配对照片可先按文件名显示，选择「拍摄时间」再读取日期。

- **快速浏览**　按空格查看大图，用滚轮或方向键切换。按 `C` 固定一张，切换另一张对比表情或构图。按 `G` 回到网格。
- **标记与筛选**　按 `P` 精选、`X` 淘汰，或用 `1` 到 `5` 评分。按住 Shift 连选，按住 Ctrl 或 ⌘ 增减选择。标记淘汰不会删除照片。
- **只修精选**　选择「精选」后双击照片。底部胶片栏沿用进入编辑时的筛选结果。按 `Esc` 退出临时工具或返回图库。

### 2. 调好第一张，复用到下一张

点击「自动优化」，按当前取景的明暗分布调整曝光、对比度、高光和阴影。想继续手动调整，可以拖动滑块或参数名称。按住 Shift 拖动时，灵敏度降到平时的五分之一。滚动数值可微调，单击可直接输入，双击滑轨可复位。

按住参数组旁的眼睛图标，临时查看关闭该组后的效果。满意后按 `Ctrl+C`，切到下一张按 `Ctrl+V`。macOS 使用 ⌘。复制内容包括调色、曲线和细节，目标照片保留自己的裁剪、旋转和镜像。

按 `A` 打开[片语助手](#片语助手)。先选一个方向，按住「对比」看进入助手前的效果，再取消不想要的参数。

<details>
<summary>查看竖幅布局、HSL 分色和浅色分屏</summary>

![竖幅照片完整显示在工具和底栏之外](docs/FrameCue-portrait.jpg)

在「HSL 分色」中用滴管点选天空，再降低对应色系的明度。相近颜色的水面也会随之变化。下方色轮可以分别为阴影、中间调和高光着色。

![蓝色明度和中间调色轮](docs/FrameCue-color.jpg)

![浅色工作区，拖动分界线比较默认显影与当前调整](docs/FrameCue-light.jpg)

</details>

### 3. 检查画面，导出副本

图库快速预览优先使用配对 JPEG 或内嵌预览。检查对焦时请进入编辑，按空格查看 100% 细节。按 `J` 查看配对的相机直出，按 `Y` 比较默认显影与当前调整。

用「裁剪」调整比例、位置、旋转和镜像。点击「导出」保存 JPEG 或 PNG 副本，默认使用裁剪后的完整尺寸，也可以指定长边和 JPEG 画质。

## 片语助手

![片语助手在右侧展示亮度分布、三个预览、强度和参数开关](docs/FrameCue-assistant.jpg)

| 方式 | 如何使用 |
| --- | --- |
| 内置离线模型 | Web 和桌面端均可使用。轻量神经网络估算曝光和白平衡。短指令通过本地规则解析，可试「提亮暗部，压低高光」。 |
| 本机 Ollama | 桌面版在「模型设置」中填写本机已有的视觉模型名。需要支持图片和结构化输出，加载模型会占用额外内存。 |
| OpenAI 或兼容接口 | 在桌面版填写模型和自己的 API Key。兼容服务需支持 Chat Completions 的图片输入和 JSON Schema。密钥只在本次运行中使用。 |

方案只涉及十项全局调色参数。按住「对比」时临时显示原来的调整。切换照片或关闭助手会放弃试调，点击「应用方案」后可以一次撤销。详见[模型配置、数据流与限制](docs/v0.4.md)。

## 快捷键

| 场景 | 操作 | 按键 |
| --- | --- | --- |
| 图库 | 快速预览 / 双图对比 / 网格 | 空格 / `C` / `G` |
| 图库 | 开始编辑 | 双击或 Enter |
| 通用 | 上一张 / 下一张 | ← / → |
| 通用 | 星级 / 清星 | `1`–`5` / `0` |
| 通用 | 精选 / 淘汰 | `P` / `X`，再次按下取消 |
| 编辑 | 打开或退出片语助手 | `A` |
| 编辑 | 相机直出 / 调整前后分屏 | `J` / `Y` |
| 编辑 | 剪切提示 / 专注 / 放大检查 | `W` / `F` / 空格 |
| 编辑 | 显示或隐藏胶片栏 / 返回图库 | `G` / Esc |

| 操作 | macOS | Windows |
| --- | --- | --- |
| 打开照片 / 文件夹 | ⌘ O / ⌘ ⇧ O | Ctrl O / Ctrl Shift O |
| 复制 / 粘贴调色 | ⌘ C / ⌘ V | Ctrl C / Ctrl V |
| 撤销 / 重做 | ⌘ Z / ⌘ ⇧ Z | Ctrl Z / Ctrl Shift Z |
| 保存编辑记录副本 | ⌘ S | Ctrl S |
| 导出照片 | ⌘ E | Ctrl E |

## 编辑记录和隐私

| 打开方式 | 调整、星级和旗标保存在何处 |
| --- | --- |
| 桌面版「文件夹」 | 首次修改后写入原片旁的 `照片名.CR3.framecue.json`，同时保留本机记录。只浏览不会创建随片文件。 |
| 桌面版「打开」、拖放或 Web 版 | 自动保存在当前应用或浏览器的本地存储中。换设备、改名或清空缓存前，请从文件名菜单另存记录。 |

- 跨设备时把原片和随片记录一起复制，再用「文件夹」打开。目录只读或记录有冲突时点击顶部文件名查看保存状态，必要时手动另存。
- 原片只读。随片记录包含文件名、尺寸、调整参数和选片信息，不包含照片像素。分享记录前请检查文件名。导出副本不复制原片 EXIF。
- 默认不上传照片。使用其他模型时，每次均需确认接收地址。只发送重新绘制的 JPEG 预览（长边最多 768 像素）、当前十项调色值和输入的文字。预览仍会呈现可见人物和场景。请根据服务方的数据政策决定是否发送。
- 请勿将私人照片、随片记录、含位置或本机目录的截图放入提交或公开 Issue。

## 格式与显影

| 项目 | v0.4.0-beta.2 |
| --- | --- |
| RAW | 重点验证 Canon EOS R8 的 CR3 RAW 和 C-RAW。也可尝试 CR2、DNG、ARW、NEF、RAF、ORF、RW2，具体取决于机型和压缩方式。 |
| 普通照片 | JPEG、PNG、WebP。透明区域铺白。 |
| 中间数据 | RAW 使用相机白平衡、16 位线性 RGB，关闭解码器自动增亮。预览和导出共享调色算法。 |
| 输出 | 8 位 SDR，目标为 sRGB。暂未显式嵌入 ICC，未提供 Display P3、HDR 审色或镜头校正。 |
| 容量 | 单张上限 200 MB、5000 万像素，预览长边最多 1680 像素。全分辨率操作还受设备内存与画布限制。 |

**打开时画面会变一次？** 受支持的 EOS R8 CR3 会先显示相机预览，再切换到可编辑的 16 位 RAW 预览。相机预览无法显示时，符合条件的 R8 文件会使用半尺寸 RAW 生成图库缩略图。快速切图会取消上一张的解码。放大和导出使用完整像素，首次操作可能仍需等待。

**为什么 CR3 和相机直出仍有差别？** FrameCue 在 EOS R8 上参考内嵌 JPEG 估算全局明暗曲线，缺少可用预览时使用 R8 基础曲线。显影不依赖外部同名 JPEG。照片风格、局部优化和降噪处理仍可能与相机不同。点击顶部文件名可查看当前显影方式。

## 构建与测试

界面使用 React、TypeScript 和 Vite，桌面外壳使用 Tauri 2。独立 Web Worker 运行 [LibRaw WebAssembly](https://github.com/garbarok/libraw-wasm-nothread)。拖动时的快速预览和松手后的高清渲染分别在后台运行。Rust 负责桌面端随片记录写入和可选视觉模型请求。

在 `npm ci` 后，按 [Tauri 平台要求](https://v2.tauri.app/start/prerequisites/) 安装 Rust 和系统工具。启动桌面开发模式前，请先关闭已在运行的独立 Vite 服务。

```sh
npm run tauri -- dev
```

| 命令 | 用途 |
| --- | --- |
| `npm test` | 测试图库窗口、配对、编辑记录、显影、离线推理与模型回复校验 |
| `npm run build` | 类型检查并生成离线 Web 版 |
| `cargo test --locked --manifest-path src-tauri/Cargo.toml` | 在 Web 构建后验证随片写入保护、模型请求、回复与取消逻辑 |
| `npm run tauri -- build` | 在当前平台构建桌面程序 |
| `npm run release:win` | 打包已构建的 Windows x64 便携版，校验成功后清理旧版 |
| `npm run format` | 格式化前端和测试代码 |

**Windows 本地发布**　用 PowerShell 7.4 或更新版本，在 Web 和桌面构建通过测试后执行 `npm run release:win`。默认读取 `x86_64-pc-windows-gnu` 目标的 release 构建。显式构建 MSVC 目标时使用 `npm run release:win -- -Target x86_64-pc-windows-msvc`。

脚本核对版本、程序、运行库、ZIP 和离线网页后，清理 `release/` 中可识别的旧版便携目录、ZIP 和 HTML，以及对应编译目录中的旧版 FrameCue 可执行文件。含额外文件的便携目录会保留。校验失败会停止清理。已有完整发布包时，可用 `npm run release:win -- -Preview` 查看待清理清单。

[持续集成](.github/workflows/check.yml) 在 Windows 和 macOS 上运行检查。维护者也可以手动触发 [macOS 预览构建](.github/workflows/mac-preview.yml) 生成通用应用归档。此流程未配置签名和公证。

升级解码器前请检查 [Embind 构建适配](build-libraw.ts)。当前固定版本的两个动态绑定在构建时替换为静态函数，以便在桌面内容安全策略下运行。建议在桌面端复测 [公开 RAW 样片与显影基线](docs/FrameCue-v0.1.md)。

## 参与反馈

欢迎通过 [GitHub Issues](https://github.com/Joknem/FrameCue/issues) 反馈问题。请附上 FrameCue 版本、系统版本、相机型号、照片格式、复现步骤和预期结果。遇到切图慢时，注明等待发生在图库预览、进入编辑还是首次放大，方便定位问题。能用内置样片复现时，优先使用样片截图。

## 路线图

- **v0.2 · 选片工作流**　文件夹浏览、胶片条、RAW 与 JPEG 配对、标记和自动保存。
- **v0.3 · 图库与显影**　已提供快速选片、双图对比、自动优化、调色复制、曲线、HSL 分色、分级、清晰度、锐化和暗角。后续验证 ICC 输出、跨屏预览和原生解码性能。
- **v0.4 · 片语助手**　离线估算、可选视觉模型、应用前对比、大图库按需渲染和 RAW 内存优化。
- **后续版本**　批量处理和自定义预设。基础编辑保持离线可用。

## 致谢与许可

示例和截图中的照片是 Luca Bravo 的 [Boathouse on a mountain lake](https://unsplash.com/photos/zAjdgNXsMeg)，[Wikimedia Commons 标注为 CC0](https://commons.wikimedia.org/wiki/File:Boathouse_on_a_mountain_lake_(Unsplash).jpg)。工作流参考 [Lumen RAW](https://github.com/hety0211/lumen-raw)。

[第三方组件和素材](docs/THIRD_PARTY_NOTICES.txt) 保留各自许可。FrameCue 自身的开源许可证尚待维护者选定。
