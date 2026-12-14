# 可复用测试脚本

这里存放需要从项目根目录之外也能稳定复用的测试与质量门禁脚本。脚本通过自身路径动态定位项目根目录，不依赖开发机盘符、用户名或当前终端目录。

## 脚本

- `powershell -NoProfile -File tests/scripts/check-release-output.ps1`：临时目录验证发布目标检查，不签名、不打包。
- `powershell -NoProfile -File tests/scripts/check-brand-shortcuts.ps1 [-Target debug|release]`：将安装模板的桌面、开始菜单函数重定向到临时目录，与迁移宏一起编译，验证冲突保护和旧目标迁移。需已生成 NSIS utils.nsh。

- `powershell -NoProfile -File tests/scripts/check-installer-name.ps1`：在临时目录验证安装器改名、签名配对、重复构建清除旧签名、缺少新产物时报错，以及 updater URL 使用新文件名；不读取真实私钥或执行安装。

- `pnpm test:workspace-dogs <playwright/index.mjs绝对路径> <浏览器exe绝对路径> [Vite端口=1441] [GIF目录]`：四尺寸深浅主题检查 GIF 解码、点击和键盘切换、布局和位置切换。模拟原生窗口销毁与重新打开，在减少动态效果下比较窗口内和独立悬浮页的帧变化。默认使用两个微型样本；自备目录至少两个 GIF，首项（优先 `sleep.gif`）须为可见变化的动图。提供 `send.gif` 时还会验证发送动作随停靠保留、跨页面传递。

- `pnpm test:pdf-preview <playwright/index.mjs绝对路径> <浏览器exe绝对路径> <两页PDF绝对路径>`：Vite 端口 1436；真实 PDF.js／Worker 读取指定测试文件，四尺寸检查两页非白像素、翻页、键盘、损坏文件错误和卸载。文件只读，截图写入临时目录；开发服务器探针不代替打包后 WebView2 验证。

- `pnpm test:file-citation-layout <playwright/index.mjs绝对路径> <浏览器exe绝对路径>`：先启动端口 1436 的 Vite；真实 Markdown 与附件组件使用模拟打开回调，四尺寸深浅主题验证文件引用链接、附件提取、键盘激活与横向溢出，截图写入临时目录。不访问用户文件或验证系统 PDF 阅读器。

- `pnpm test:side-chat-layout <playwright/index.mjs绝对路径> <浏览器exe绝对路径> [Vite端口=1436]`：先启动 Vite，挂载真实侧聊 Hook／面板与模拟 IPC，四尺寸深浅主题验证切换保留、隐藏回复、独立草稿、返回／重开、关闭与 Runtime 重置、长回复内部滚动、错误提示显隐、顶部关闭按钮命中、输入框边界、字号及键盘焦点；截图存入临时目录，不挂载完整 App，不访问用户历史或真实模型。

- `powershell -NoProfile -File tests/scripts/check-window-icon.ps1 -ProcessId <运行中的客户端PID>`：通过真实 Win32 窗口读取 `ICON_SMALL` / `ICON_BIG`，要求窗口大图标存在，并同时与该进程 EXE 资源和源码 `src-tauri/icons/icon.ico` 逐像素一致，防止 EXE 与窗口一起使用旧资源。导出窗口大小图标、EXE 图标和源 ICO 共四张 PNG 到临时目录；可用 `-SourceIconPath` 指定其他版本的 ICO。先启动待测 Debug 客户端并等待窗口初始化；脚本不启动或关闭进程，也不清理系统图标缓存。此检查不读取 Explorer 实际绘制的任务栏按钮，不能替代屏幕验收或固定快捷方式验证。

- `pnpm test:composer-timeline-layout <playwright/index.mjs绝对路径> <浏览器exe绝对路径>`：Vite 端口 1436；挂载真实时间线和输入框拖动控件，按左右栏默认宽度扣除可用区域，四尺寸验证输入框向上展开、左右导航／滚动轨道／底部固定、最新回复避让、历史浏览锚点、键盘缩放和 Escape 恢复；320px 输入高度检查两侧导航点击命中并实际点击返回最新；覆盖 reduced-motion，使用模拟会话。

- `pnpm test:history-order-layout <playwright/index.mjs绝对路径> <浏览器exe绝对路径> [Vite端口=1436]`：先启动对应端口的 Vite；真实历史列表与模拟会话验证四尺寸拖动、插入线、持久化、置顶边界、Escape、键盘排序及焦点、未读标记、右键操作／外部点击、长标题、边缘滚动和 reduced-motion。截图写入临时目录，不访问用户历史或 Core，不等价于真实 WebView2 人工验收。

- `pnpm release:verify [资产目录]`：独立校验安装器 minisign 签名、可信注释签名、Updater 版本／签名／下载文件名，以及 release 目录中 Core 与三个 companion 的 SHA-256；不读取私钥。
- `pnpm runtime:probe-async-question [Runtime exe]`：隔离 CODEX_HOME 和本机模拟 Responses 网关，验证真实 Core 发出异步问题、回答封装回传、冷恢复及运行中 steer 接收，不使用真实凭据或用户数据。
- `check-async-question-layout.mjs <playwright/index.mjs绝对路径> <浏览器exe绝对路径> [Vite端口=1436]`：挂载真实异步问答卡片，验证四尺寸深浅主题、选项题自由输入、键盘焦点、非模态草稿保留、发送中锁定和完成状态，以及当前会话代码审查的目标选择与提交。只模拟发送回调，不访问模型或用户历史。
- `check-rust.ps1`：加载 Windows C++ 编译环境，在独立临时 target 目录中依次执行 `src-tauri` 的 `cargo check`、`cargo test --lib` 和严格 Clippy（警告视为错误）。
- `run-quality-gates.ps1`：依次运行类型检查、ESLint、Vitest、高德 Bun 离线测试、生产构建、Knip、完整 Rust 质量检查和 `git diff --check`。完整门禁需要 Bun，高德测试不访问真实 API。
- `probe-runtime-upgrade.mjs [候选 exe] [旧版 exe]`：验证三档原生权限、切换模型后保留权限、首屏分页与冷恢复、提供方与 DeepSeek 目录、文件大小、当前会话审查、消息 ID、已读冲突、分组、回退、分叉、归档、队列和只读侧聊隔离。提供旧版 exe 时在隔离目录生成旧历史，验证官方 CLI 及启动后台迁移。仅使用本机模拟 Responses，不访问用户会话或真实模型服务，不执行提权或文件写入工具。
- `check-terminal-interaction-layout.mjs`：挂载真实终端交互组件，在四种窗口尺寸下检查默认折叠、键盘切换、字号和横向溢出。

## 调用

推荐使用 package 入口：

```powershell
pnpm typecheck
pnpm lint
pnpm test
pnpm test:amap
pnpm test:quality
```

下面的相对路径命令从仓库根目录执行；从其他目录调用时，将 `-File` 改为脚本的绝对路径。脚本自身会定位仓库根目录：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tests/scripts/run-quality-gates.ps1
```

模块级测试仍与源码放在一起（例如 `src/**/*.test.tsx` 和 `src-tauri/src/**/*_tests.rs`），这样可以保持测试与被测模块的导入、夹具和职责边界清晰；它们不是独立运行脚本，不移动到这里。
## 扩展管理检查

- `pnpm test:mcp-layout <playwright/index.mjs绝对路径> <浏览器可执行文件绝对路径> [端口]`：先启动对应端口的 Vite（默认 1435）；挂载真实 MCP 管理组件与模拟配置，验证四尺寸列表／编辑表单、长名称截断、刷新保留草稿、焦点、模态删除取消、Escape、外部关闭及 reduced-motion。截图保存至系统临时目录，不访问真实 MCP 服务或凭据。

- `python -B -X utf8 tests/scripts/test_tuzi_skill.py`：需要 httpx、Pillow；模拟 Windows 注册表和 HTTP 响应，验证兔子生图配置优先级、默认地址、请求路由、不重试及错误脱敏，不读取真实密钥或发送收费请求。此专项不在通用 `test:quality` 中。

- `python -B -X utf8 tests/scripts/test-amap-travel-map.py`：需要 Pillow 和中文字体；离线验证高德底图缓存参数、旧缓存拒绝、错误脱敏、公交与其他路线线型、示例四类产物及拒绝覆盖。合成底图测试不代表真实地图对齐验收；此专项不在通用 `test:quality` 中。

- `python -X utf8 tests/scripts/test-office-helpers.py`：使用具备 PyMuPDF、python-docx、python-pptx、openpyxl 和 PyYAML 的 Python 环境验证办公渲染与模板边界。PDF 渲染为真实调用，LibreOffice 分支使用模拟转换；此独立检查不在通用 `test:quality` 中。

## 模型渠道检查

- `pnpm test:channel-layout <playwright/index.mjs绝对路径> <浏览器可执行文件绝对路径> [端口]`：先启动 `pnpm dev --host 127.0.0.1 --port 1435`；脚本挂载真实的 `PreferencesPanel`（模型渠道分区）与 `ModelSettingsPanel`，检查四尺寸浅深主题布局、模态框边界、字号下限、高级设置和主设置的焦点循环、删除二次确认、Escape 关闭和 reduced-motion，截图保存到系统临时目录。
- `pnpm test:composer-layout <playwright/index.mjs绝对路径> <浏览器可执行文件绝对路径> [端口]`：先启动 `pnpm dev --host 127.0.0.1 --port 1435`；脚本挂载真实目标栏、提示、待发送列表及添加／权限／发送控件，检查四尺寸布局、输入区向上拖拽／底部固定／高度上下限／键盘调整、行与按钮尺寸、缩略图、长文截断、滚动上限、菜单边界、Escape 焦点返回、外部关闭、文字下限与 reduced-motion，截图保存到系统临时目录。使用模拟回调，不代表真实 Runtime 或 WebView2 链路验收。
- `pnpm test:markdown-code-layout <playwright/index.mjs绝对路径> <浏览器可执行文件绝对路径> [端口]`：先启动 `pnpm dev --host 127.0.0.1 --port 1435`；脚本挂载真实 Markdown 回复，检查代码块整列宽度、长行滚动与换行切换、复制按钮焦点和四尺寸边界，截图保存到系统临时目录。

- `pnpm test:studio-workspace <playwright/index.mjs绝对路径> <浏览器可执行文件绝对路径> [端口]`：在完整前端验证四尺寸和浅深主题下的模式卡片、输入提示、草稿保留、顶部导航、主题单选和弹窗焦点恢复；不连接桌面 Runtime。
- `pnpm test:workbench-layout <playwright/index.mjs绝对路径> <浏览器可执行文件绝对路径> [端口]`：Vite 默认端口 1435；使用实际历史列表、菜单和 Markdown 组件与模拟工作台，检查四尺寸深浅主题、历史标题 hover 稳定、截断、消息列与 Composer 对齐、菜单焦点、Tab、Shift+F10、Escape、外部点击；在 reduced-motion 模式截图（不单独断言动效计算值）。截图写入临时目录，不代表真实 WebView2 人工验收。

## Soft Notebook 界面

`node tests/scripts/check-history-projects.mjs <playwright/index.mjs绝对路径> <浏览器exe绝对路径> [Vite端口=1437]`：先启动对应端口 Vite；四尺寸深浅主题、reduced-motion 下检查普通对话根级显示、项目会话嵌套及 36px 内容缩进、项目拖拽／Escape 取消／刷新保序／键盘移动、自选日期目录保留、移除置顶与运行会话、刷新保留、键盘重新添加、焦点、项目右键移除和置顶／取消置顶刷新保序。使用模拟会话，不访问真实 Core 历史。

启动 `pnpm dev --host 127.0.0.1 --port 1435` 后运行：

```powershell
pnpm test:soft-notebook-layout <playwright/index.mjs绝对路径> <浏览器可执行文件绝对路径> 1435
```

使用真实组件和模拟数据，覆盖1440×900、1280×780、1024×720、900×700下的技能列表/详情、斜杠菜单、设置、空状态、Portal、深浅主题与系统实时切换；检查文字对比度、字号下限、图标、无框行、焦点、Escape及外部点击。截图输出在脚本报告的临时目录。不会读写真实渠道凭据或连接Runtime；主工作台/输入/渠道/MCP/草图另用对应专项探针。

设置共有六个分类；本探针覆盖个性化、外观、运行环境、诊断及无素材空状态。模型渠道由 `test:channel-layout` 检查。桌宠已移至左栏独立页面，`test:workspace-dogs` 覆盖停靠避让、规则编辑、模拟导入和两包规则隔离，`test:studio-workspace` 检查左栏顺序与草稿保留。

技能使用上述 `test:soft-notebook-layout`，MCP 使用 `test:mcp-layout`。两者覆盖范围不同，均不证明真实在线扩展服务可用。
