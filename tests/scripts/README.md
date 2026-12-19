# 测试脚本与验收边界

以下命令从仓库根目录执行。这里说明**如何验证**；已通过的版本、日期和未覆盖范围见[测试与发布状态](../../docs/status/testing-release-status.md)。

## 日常检查

- `pnpm test:quality`：依次运行 `pnpm typecheck`、`pnpm lint`、`pnpm test`、`pnpm test:amap`、`pnpm build`、`pnpm quality:knip`、兼容组件构建和 Go test/vet、`pnpm bridge:probe`、Rust 检查及 `git diff --check`。需 Bun、Go 和已暂存的 Core。此命令不构建桌面程序。
- `pnpm bridge:stage` 后运行 `pnpm bridge:probe`：使用本机回环模拟四种协议，在临时工作区仅批准读取测试文件，验证同线程切换、工具回传、冷恢复和断管退出。设置 `XIZHOU_BRIDGE_METRICS=1` 另采样 Windows 进程工作集及短时空闲 CPU。
- 仅在用户明确授权时运行忽略项 `cargo test --manifest-path src-tauri/Cargo.toml --lib probe_named_gateway -- --ignored --nocapture`。只设置 `XIZHOU_PROBE_CHANNEL` 为已激活的 HTTPS 渠道名时只读目录；另指定 `XIZHOU_PROBE_MODEL`（目录中的 ID）和 `XIZHOU_PROBE_PROTOCOL`（responses/chat/claude/gemini）会额外发起一次**可能计费**的短回复测试。不设置密钥环境变量、不触碰真实会话，不包含在日常检查内。
- `pnpm rust:check`：加载 Windows C++ 编译环境，在仓库根目录的 `.codex-shell-cargo-check/` 执行 Cargo check、库测试与严格 Clippy。该目录与桌面构建隔离，不随系统临时目录变化。首次准备见[源码运行](../../README.md#从源码运行)。
- `pnpm test:protocol-surface`：单独测试协议调用面检查逻辑，不代替[候选内核门禁](../../README.md#升级内核)。

## Runtime 专项

以下命令使用真实 Core 和隔离数据目录。涉及对话的前四项使用本机模拟 Responses 服务，不验证第三方模型、计费或实际提权。

| 命令 | 检查内容 |
| --- | --- |
| `pnpm runtime:probe-protocol` | 会话设置、队列增删和通知、分页历史、文件元数据。不能据此认定运行中切换模型可用。 |
| `pnpm runtime:probe-goal` | 目标相关 RPC 和通知。 |
| `pnpm runtime:probe-async-question [Runtime exe]` | 提问、答案封装、冷恢复与运行中引导。 |
| `pnpm runtime:probe-upgrade [候选 exe] [旧版 exe]` | 权限、恢复、模型目录、审查、已读、分组、分叉、队列与侧聊等。提供旧版时生成隔离旧历史并验证 CLI 和后台迁移。 |
| `pnpm runtime:probe-tools [程序目录]` | 默认使用已构建的 Debug 目录，隔离 PATH 后检查随包 `rg`。 |

跨盘迁移专项：先运行 `pnpm rust:check`，将当前进程的 `XIZHOU_STORAGE_TEST_BIN` 指向本次 `Running unittests src\lib.rs` 打印的可信测试程序，再运行 `pnpm runtime:probe-upgrade`。测试从系统临时目录复制到仓库内独立临时子目录，只有两者在不同磁盘时才覆盖跨盘。检查历史恢复、附件副本和原会话未被追加；两个临时目录在结束时清理。

Windows MXC 专项：在支持 MXC 的机器上为 `pnpm runtime:probe-upgrade` 设置进程变量 `XIZHOU_TEST_MXC=1`。检查就绪状态、Core 选择日志，并在仓库独立临时目录验证只读拒绝、工作区允许创建目录。与跨盘迁移专项一起启用时，还会在临时源库写入 `elevated` 配置，验证迁移后配置内容不变并重复沙箱检查。

**以下两项会请求真实上游，可能计费。** `pnpm runtime:probe-model-parameters` 验证参数传递，`pnpm runtime:probe-local-tool` 涉及本地工具执行。仅在明确授权后运行，在当前进程提供 `CODEX_SHELL_PROBE_BASE_URL`、`OPENAI_API_KEY` 并确认 `CODEX_SHELL_PROBE_MODEL`。不要将实际凭据写入命令示例、仓库或测试日志。

## 浏览器专项

默认只在内存中截图。需要留证时，将 `XIZHOU_TEST_SCREENSHOTS` 设为专用输出目录的绝对路径；各脚本按名称分目录，同名截图覆盖。复核后清理本次截图并取消该变量。

先启动对应端口的 Vite，再从另一个终端运行探针。前两个参数分别是 Playwright 的 `index.mjs` 和浏览器可执行文件的绝对路径。例如：

```powershell
pnpm dev --host 127.0.0.1 --port 1435
# 另一个终端
$playwrightEntry = 'C:\tools\playwright\index.mjs'  # 替换为实际路径
$browserPath = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
pnpm test:workbench-layout $playwrightEntry $browserPath 1435
```

除标明固定端口的脚本外，可在两个路径后指定端口。按 [UI 验收分级](../../AGENTS.md#ui-验收分级)选择专项，对照[设计验收清单](../../DESIGN.md#acceptance-checklist)补查脚本未覆盖的状态。各专项使用前端、组件夹具或模拟 IPC，不能替代完整 WebView2、真实凭据或服务验收。截图位置以脚本输出为准。

| pnpm 命令 | 默认端口 | 重点 |
| --- | --- | --- |
| `pnpm test:studio-workspace` | 1435 | 工作台导航、模式、主题、动画开关取消与保存、草稿、弹窗焦点恢复、分栏拖动与三档预览宽度跨页对齐，含 1920×1080。 |
| `pnpm test:workbench-layout` | 1435 | 消息时间与操作布局、复制反馈与重试、标题截断、列对齐、菜单键盘与外部关闭。reduced-motion 仅截图。 |
| `pnpm test:soft-notebook-layout` | 1435 | 技能列表与详情、斜杠菜单、设置（目录统计延迟、工作目录切换与恢复、清理预览与确认配色、沙箱重试忙态和诊断清空范围）、空状态、Portal、对比度、系统主题切换与浅深预览取色。 |
| `pnpm test:history-projects` | 1437 | 普通对话跨目录分组、项目嵌套、排序、置顶、移除与重新添加、刷新保序。 |
| `pnpm test:history-order-layout` | 1436 | 会话拖拽与键盘排序、未读菜单、取消、焦点与边缘滚动。 |
| `pnpm test:composer-layout` | 1435 | 输入区缩放、队列、权限、菜单与焦点、系统减少动态效果时停止键描边仍移动及应用关闭动画后静止，以及窄输入框中图片和文件移除的点击区与键盘操作。 |
| `pnpm test:composer-timeline-layout` | 固定 1436 | 三档宽度下输入框与回合对齐，拖高输入框后的导航命中、滚动轨道、最新回复避让与历史锚点。 |
| `pnpm test:side-chat-layout` | 1436 | 侧聊输入框上边框拖动与键盘调高、选模、推理强度、恢复跟随、焦点、切换保留、草稿、后台回复、关闭／重置、滚动和错误提示。 |
| `pnpm test:async-question-layout` | 1436 | 选项、自由输入、提交锁定和键盘操作。 |
| `pnpm test:terminal-layout` | 1435 | 折叠、键盘、字号与溢出。 |
| `pnpm test:markdown-code-layout` | 1435 | 代码长行与换行、表头复制与焦点、表格对比度、流式横滚位置与 TSV 内容。 |
| `pnpm test:file-citation-layout` | 固定 1436 | Markdown 引用、附件提取和键盘激活；模拟文件打开。 |
| `pnpm test:explorer-menu-layout` | 1435 | 文件树上下文菜单与窗口边界。 |
| `pnpm test:image-annotation-layout` | 1435 | 图片批注与草图编辑。 |
| `pnpm test:pdf-preview` | 固定 1436 | **第三个参数必须是两页 PDF 的绝对路径**。真实 PDF.js 和 Worker 验证渲染、翻页、损坏文件和卸载。 |
| `pnpm test:channel-layout` | 1435 | 渠道行操作命中、按厂商新增、编辑、删除确认、同步失败与重试；偏好保存、关于页更新开关与模拟下载、取消及安装失败恢复、关于和高级设置焦点循环与目录请求。 |
| `pnpm test:mcp-layout` | 1435 | 列表刷新与表单校验时的位置稳定性、编辑、刷新保留草稿、删除确认与关闭。 |
| `pnpm test:workspace-dogs` | 1441 | 通过宿主验证欢迎页、停靠和悬浮窗，覆盖模拟导入、改名、删除、动作关联和规则恢复。[精灵图专项](pet-sprites.mjs)检查素材包菜单、键盘焦点与试用重试、小白连播与扩展时序、同规格换图与循环帧替换、编码失败重试、PNG 往返、保存时离开页面及停用后的跨窗同步。[双狗联动](pet-friends.mjs)核对精选来源、扩展帧边界、四尺寸双主题下的预览与动作区布局、按角色试播、动作模板与步骤、任务打断。悬浮菜单仅测右键和键盘命令触发，系统菜单另用 Windows Debug 验收。 |
| `XIZHOU_TEST_WORKSHOP=1` 下运行 `pnpm test:workspace-dogs` | 1441 | [工坊专项](pet-workshop.mjs)使用真实内置 GIF；端口后可另传原版 GIF 目录。逐张解码、四尺寸双主题切页定位、管理页标题对齐与制作菜单键盘操作、拖放与连线、取消与替换、节点删除与撤销、编排默认展开与选模、目录重试与恢复跟随、内嵌工坊切换会话、后台完成与焦点隔离、模拟插件对话连续编辑与撤销、取消、手改中止和失败恢复、工具条焦点与缩放、贴边和未接线试播、素材与整链预览、方案启用和文件往返、错误恢复、实际播放器与模拟工作台信号。连播跨模板后进入画布，复测草稿定位、绑定冲突取消和确认替换。 |

桌宠播放检查默认使用两个微型样本。可在端口后传入 GIF 目录，至少两个文件，首项（优先 `sleep.gif`）须有可见帧变化。提供 `send.gif` 时还会检查发送动作在停靠和跨页时的传递。图库检查另加载仓库精选素材，验证平铺、翻页、折叠恢复、滚动边界与角色设置，再切回窗口内检查抚摸、长按、审批及输入响应。夹具模拟按 ID 读图、工作台事件和跨窗规则联动；不验证原生文件选择器或缩略图编码。目录导入、旧库和单帧图另跑 `pnpm rust:check`。

## 技能离线专项

- `pnpm test:amap`：用 Bun 运行 [高德回归用例](../amap)，测试和模拟响应不随技能安装。
- `python -B -X utf8 tests/scripts/test_image_gen.py`：需 httpx、Pillow。模拟注册表和 HTTP，验证渠道隔离、协议选择、参考图上传、响应解析、下载跳转、遮罩拒绝、不重试及错误脱敏。
- `python -B -X utf8 tests/scripts/test_image_preview.py`：需 Pillow。检查缩放、透明背景、方向、输入限制、纯色抠图与防覆盖。
- `python -B -X utf8 tests/scripts/test-amap-travel-map.py`：需 Pillow 和中文字体。检查缓存、错误脱敏、路线线型与产物；合成底图不代表真实地图定位验收。

## Windows 与发布专项

从仓库根目录用 `powershell -NoProfile -File tests/scripts/<脚本名>` 调用下列脚本，参数放在脚本名后。前三项使用临时目录，不执行实际安装。

- `check-release-output.ps1`：发布目标目录保护，不签名、不打包。
- `check-installer-name.ps1`：安装器改名、签名配对、旧签名清理、缺失产物和更新地址，不读取私钥。
- `check-brand-shortcuts.ps1 [-Target debug|release]`：需已生成 NSIS `utils.nsh`。编译模板和迁移宏，检查桌面与开始菜单的冲突保护和旧目标迁移。
- `check-window-icon.ps1 -ProcessId <客户端PID>`：先启动客户端。比对真实窗口大图标、EXE 和源码 ICO，默认不保存图片，指定 `-OutputDirectory` 才导出四张 PNG；可用 `-SourceIconPath` 指定 ICO。不关闭进程、不清理系统缓存，也不验证任务栏实际绘制或固定快捷方式。

`pnpm release:verify [资产目录]` 单独核验安装器 minisign 签名、可信注释、更新清单与 release 目录中 Core 和三个配套文件的 SHA-256，不读取私钥。构建与上传见[发布 Windows 安装包](../../README.md#发布-windows-安装包)。
