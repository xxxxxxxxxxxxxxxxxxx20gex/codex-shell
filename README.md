# 栖舟 · Qizhou

**用自己的 API Key，把 GPT、DeepSeek 和项目开发工作放进一个 Windows 桌面工作台。**

栖舟（**Qizhou**，原名 Codex Shell，历史简称 **CS**）是面向个人开发者的 Windows 智能体工作台。通过图形界面配置 OpenAI / GPT、DeepSeek 或兼容网关，保存自己的模型渠道，让 AI 在项目中阅读代码、执行命令、修改文件；对话、执行过程和代码变更都能在同一个窗口查看。

产品名为「栖舟」，使用雾蓝纸舟图标；Cargo/npm 包名和程序文件名为 `xizhou`，打包脚本输出 `xizhou_<版本>_x64-setup.exe`。v0.3.2 已统一 Windows 产品名称、安装器、卸载列表和快捷方式显示为「栖舟」。新安装默认目录为 `%LOCALAPPDATA%\xizhou`，程序文件名为 `xizhou.exe`；覆盖升级复用已有安装目录。旧安装注册键、应用标识、数据目录、凭据条目和更新地址仅用于兼容保留，既有会话无需迁移。安装时会迁移本应用的旧桌面／开始菜单快捷方式；Windows 已固定的旧任务栏项目若仍缓存旧名，可取消固定，再从“栖舟”快捷方式固定。本文历史简称 CS 均指同一应用。

CS 复用原版 `codex app-server` 作为执行内核，提供独立的桌面界面和数据目录。模型渠道采用 API Key 配置，无需登录 OpenAI / ChatGPT 账户，也不会改动官方 Codex 的会话与设置。

[下载 Windows 版](https://github.com/xxxxxxxxxxxxxxxxxxx20gex/codex-shell/releases/latest) · [配置 GPT / DeepSeek](#配置-gpt--deepseek) · [从源码运行](#从源码运行)

已发布版本 `v0.3.2` 使用 Codex Core `0.160.1`，提供 Studio Notebook、项目管理、关于页和低频更新提示；也可[从源码构建 Debug 桌面端](#从源码运行)。从旧版升级前，请关闭栖舟并备份 `%USERPROFILE%\.codex-shell`（自定义 CODEX_HOME 请备份对应目录）；Core 会迁移旧历史，降级安装器不能还原数据。

源码开发版使用 Studio Notebook：左栏「新建对话」下方可打开「技能」，点击「返回会话」继续当前对话，新对话可选择直接开始、制定计划或设定目标；切换时保留草稿。浅色使用珍珠灰底和淡紫主动作，深色使用中性黑灰。新配置默认浅色；已有主题选择会保留，可在“设置 → 外观”切换浅色、深色或跟随系统。公开安装器版本以 Releases 为准。

## 为什么值得使用

- **GPT / DeepSeek 图形化配置**：选择厂商，填写 API Key 和服务地址，在界面中选择模型，无需手动编辑 Codex 配置文件。DeepSeek 提供随应用维护的模型目录，也可填写自定义模型 ID。
- **多个渠道，分别保存参数**：官方 API、自建服务或兼容网关可分别保存；每个渠道保留自己的默认模型与对话参数，切换回来不用重新填写。
- **一个窗口完成开发任务**：发送文字、截图和文件，用 `@文件` 引用项目内容；在同一条时间线查看命令、工具活动、文件变更和最终回答，右侧直接浏览项目文件。
- **多个任务并行，历史可管理**：Session 可并行执行，并支持置顶、归档、删除、重命名和从已完成回合分叉；最后一条用户消息可回退编辑后重新发送。
- **运行中也能继续沟通**：新消息可排队等待，或用 Steer 引导当前任务；Goal、Plan 和 Review 入口直接接入 Codex Core 的原生能力。
- **侧边聊天不打断主线**：从当前对话打开独立的临时只读侧聊，讨论代码或思路，不写入主会话历史；切换主 Session 后保留消息与草稿，切回即可继续。
- **用图片和草图表达问题**：预览本地图片、添加位置批注；还可用 `/绘图` 打开空白画布，或在本地图片上画线、标记后作为附件发送。托管图片仅支持查看。
- **回复中的文件能直接找**：本地图片和 Markdown 资源集中展示，文件可在 CS 中预览或定位；资源列表先核对文件是否存在，避免把失效路径显示为附件。
- **执行边界清楚**：支持只读、工作区写入和完全访问等原生权限范围，审批请求与工具状态集中展示。
- **按需扩展工作流**：管理 Skills 和 MCP；栖舟内置目录提供生图、高德地图、项目文档管理、凭证管理和 栖舟文档技能，安装后按需启用，外部依赖和 Key 由用户配置。
- **与官方 Codex 隔离**：配置、Session、SQLite、日志、缓存、Skills 和默认项目目录独立保存，不污染官方 Codex。

多个 Session 共用当前激活渠道；切换渠道需等待任务结束，并会重启执行核心。模型调用使用你配置的服务，费用由对应服务商收取，CS 不提供内置 API 额度。侧边聊天固定只读，每个主会话独立保留一个，最多保留 10 个；主动关闭对应侧聊、永久删除所属主会话、重启应用或重置执行核心后清理，不会持久保存。它适合临时讨论，不负责修改文件或处理审批。

## 产品界面

桌面端默认最大化打开，保留任务栏和窗口控制按钮；可通过右上角“还原”或双击标题栏恢复普通窗口。普通窗口按当前显示器可用区域宽、高的 85% 居中，扣除任务栏并适配 Windows 缩放；最小尺寸为 900×640 逻辑像素，屏幕更小时以可用区域为上限。目前不记忆上次退出时的窗口大小，下次启动仍默认最大化。

普通窗口跨显示器或缩放变化时会更新最小尺寸，尽量保留手动调整后的大小和位置，仅在不符合新屏幕边界时调整；最大化或最小化状态下暂缓调整，恢复普通窗口后再处理。

CS 将模型回答、执行过程、文件变更、回复文件和折叠过程资源整合到同一条时间线中；左侧管理多 Session，底部输入区支持模型、权限、排队/引导和附件操作，右侧按需打开项目文件与侧边聊天。

![Codex Shell 产品界面](docs/assets/product-showcase.png)

> v0.1.13 历史界面示例，仅演示过程折叠和图片预览。当前界面采用 Studio Notebook。

回复中的本地文件链接、资源缩略图和文件变更条目可右键选择“复制绝对路径”；相对链接按当前会话项目解析，复制结果不包含行号。

回复中引用的本地图片、Markdown、PDF 和表格统一显示在“回复附件”：图片显示缩略图，文档显示紧凑文件行，可打开或在资源管理器定位。Markdown 反引号路径也会收集。过程资源默认折叠，展开后只显示文件行；同一路径不重复收集，不同路径的原图和预览仍分别保留。正文蓝色链接继续可点击。文件是否生成成功应以实际文件和工具结果为准。

会话名称优先显示已保存的名称；没有名称时，以首条消息预览的纯文本作为回退。列表和顶部最多显示 60 个可见字符，悬停可查看完整名称，重命名输入保留全文。此过程不调用模型自动命名，也不会把显示截断结果保存到会话中。

左侧历史列表从上到下依次显示项目、置顶会话和普通对话。拖动项目标题可移动整个项目；拖动会话标题只调整同组内的会话，置顶会话单独排序。蓝线表示放置位置，按 `Escape` 取消；键盘聚焦标题后可按 `Alt+↑` 或 `Alt+↓`。归档视图不能排序。顺序按本机数据目录保存，重启保留，不移动磁盘文件。较旧的会话仍需“加载更多”才会显示。

## 核心工作方式

`v0.3.2` 已正式发布并接入线上更新，更新内容与兼容说明见 [发布说明](docs/releases/v0.3.2.md)。已有客户端可在“设置 → 运行环境 → 检查并更新”升级。

右键项目标题可置顶、取消置顶或从侧栏移除。移除只隐藏该项目及其会话（含置顶和归档），不删除文件或中断任务。通过“添加项目”或在首页重新选择同一文件夹即可恢复。项目列表按本机数据目录保存，也可收录空项目。

默认日期目录只用于后台存储，普通对话直接平铺显示。源码版中，入队失败可点“恢复编辑”；若显示“未确认”，先核对会话再发送，避免重复。副本仅保留在本次应用运行期间，切换数据目录前请先处理。

### 管理扩展

- 左栏 **技能** 只管理技能，按 **栖舟内置、个人、系统** 分组。兔子生图 `image-gen`、高德地图 `amap` 、项目文档管理 `project-management-docs` 和凭证管理 `local-credential-memory` 安装前后留在 栖舟内置组；栖舟文档 `cs-docs` 安装前后固定在系统组。内置技能安装后会请求 Core 默认关闭，失败或有效状态仍启用时明确提示。个人组包含独立用户技能；系统组汇总系统、项目和管理员技能，后两者保留来源标签。支持从本地目录安装个人技能；项目和管理员技能不提供卸载入口；栖舟文档仍支持安装、启停和卸载，底层使用 CS 隔离用户目录。对话 `/skills` 汇总所有已启用技能。
- 在 Composer 的 **MCP** 面板添加、编辑、启停或删除用户级服务器，支持 stdio 命令、JSON 参数数组、环境变量引用及 HTTP。原配置中未编辑的工具策略等字段会保留；项目或管理员层配置不会被此表单删除。
- HTTP 接入使用 Streamable HTTP：远程地址要求 HTTPS，仅本机回环地址允许 HTTP；旧的远程 HTTP 配置仍可禁用或删除，启用前需改为 HTTPS。Bearer Token 输入后保存到 Windows Credential Manager，普通配置只写环境变量名。新增或更换 Token 后，等待任务结束，在“设置 → 运行环境”重启使其生效；不会自动中断当前任务。stdio 服务的密钥可通过系统环境变量引用。
- 保存期间 MCP 面板暂时禁止关闭；刷新保留草稿及原编辑版本，出现配置冲突时需返回列表重新编辑。配置／凭据处理完成但重载失败时，可点击“刷新”重试；凭据保存失败需重新编辑输入 Token，删除凭据失败可在确认框重试。
- Skill 列表和内容弹窗统一使用滑动开关表示启用／关闭，源码开发版的启用态在浅色下为淡紫、深色下为中性灰。点击 Skill 可阅读指令正文，开关写入 Core 配置，以服务端返回的有效状态为准。内容弹窗支持关闭按钮、Escape 和点击外部关闭。

MCP 的 reload、OAuth 和已配置服务器可能主动连接各自服务端；这些通信独立于模型请求。

栖舟内置目录的兔子 `image-gen` Skill 使用独立生图配置：`TUZI_API_KEY` 支持进程、Windows 用户和系统环境变量（按此优先级读取），地址默认 `https://api.tu-zi.com/v1`，可通过 `TUZI_BASE_URL` 覆盖。首次使用见 [配置说明](bundled/skills/image-gen/references/cli.md#首次配置)。
栖舟内置目录也提供“高德地图” `amap`，支持地点、路线、距离和天气查询；驾车可设置有序途经点及避收费等路线偏好，地点搜索可分页（同一查询最多 200 条）。地址路线遇到多个候选时会停止并要求确认，不默认选第一个。安装后默认关闭，安装和卸载前后都留在内置组。它依赖系统 PATH 中的 Bun，以及 Windows 用户环境变量 `AMAP_MAPS_API_KEY` 中的高德 Web 服务 API Key；设置后重启 CS。CS 不内置 Bun、不复用对话渠道密钥。已有安装不会被覆盖；更新内置 Skill 请先备份自定义内容，再卸载重装。命令示例见 [高德地图](bundled/skills/amap/references/examples.md)。

高德 Skill 还提供[真实地图行程图模板](bundled/skills/amap/references/travel-map.md)，可生成带时间表的 PNG、图片型 PDF、预览和数据记录；出图另需 Python 3、Pillow 和中文字体，CS 不捆绑这些依赖。支持地铁、公交、步行、骑行与明确标注的示意段；底图缓存校验中心和缩放等参数。旧地图缓存没有参数记录时需要换新缓存路径重新下载。模板不自动核实班次、门票或住宿，不使用生图替代真实地图。
办公能力应作为独立 Skill 安装和使用；栖舟不管理 Codex Core 插件或插件市场。办公 Skill 可自行声明 PDF、DOCX、XLSX、XLSM、CSV、TSV、PPTX 等格式及本地 Python 依赖。

“项目文档管理” `project-management-docs` 提供文档治理、索引维护和代码／文档对齐，不需要额外脚本、依赖或密钥。它沿用用户项目既有文档入口，不创建明文凭证文件，并保留必要的发布验证证据；随 v0.1.13 安装包提供，安装后默认关闭，需自主启用，不提供后台自动同步。

Skill 所需 Python、LibreOffice 等依赖由 Skill 自己声明和检查；CS 只负责展示 Skill 的安装、启停和错误信息。

如需继续使用原有 Codex 插件中的技能，请将其迁移为独立 Skill 并按 Skill 目录安装。
v0.2.0 起内置目录提供“凭证管理” `local-credential-memory`，安装后默认关闭。它按授权使用 `%USERPROFILE%\.codex-shell-credentials\credentials.toml` 明文文件，可用 `CS_CREDENTIAL_MEMORY_PATH` 指定位置；不会自动读取 Codex 凭证，也不会导出 CS 渠道的 Windows Credential Manager 密钥。请限制该文件的访问权限。

更新应用不会覆盖已安装的用户 Skill；已有安装请备份自定义修改后，在 栖舟内置目录卸载并重新安装新版，再按需启用。

```text
CS 桌面壳（Tauri + React）
        │  stdio JSON-RPC
        ▼
原版 codex app-server
        │
        ▼
你选择的模型网关 / 模型服务
```

CS 不修改 Codex Core，也不在前端复制一套 Agent 执行循环。所有智能体执行、工具调用、审批、Session 持久化和协议事件仍由 `codex app-server` 负责，CS 只做可靠的桌面呈现和交互编排。

### 可选桌宠（开发版）

打开左侧「技能」下方的 **桌宠**。点「导入 GIF」多选有权使用的本地文件，确认后替换一套自定义表情包及其规则，原文件不变。副本保存在 `%LOCALAPPDATA%\com.codexshell.desktop\desktop-pet-custom.json`。也可切回「原始」包，它读取 `%LOCALAPPDATA%\com.codexshell.desktop\plugins\desktop-pets\源码\assets`，兼容 [desktop-pets](https://github.com/remake1026/desktop-pets) 的素材目录，不执行外部代码。素材不随安装包分发。每包最多 32 个 GIF，每个不超过 256 KiB，宽高各不超过 1024 像素。

选择「窗口内」时，桌宠在欢迎页居中，发送第一条消息或打开历史对话后停在输入框左侧。「桌面悬浮」支持拖动，单独关窗等同于「关闭」。退出栖舟保留显示偏好。关闭桌宠不会删除素材。单击或按 Enter／空格随机切换动作。

两套表情包分别保存规则。选择默认表情，修改自动切换开关、时段外轮播间隔（5–3600 秒，默认 60 秒）和每日时段后点「应用规则」。时段按电脑本地时间，可跨午夜，开始包含、结束不包含，重叠取第一条；点击切换可临时覆盖时段表情约 5 秒。关闭自动切换仍会播放 GIF 本身。

开启「自动切换」后，启用桌宠、主会话收到消息、成功完成回合、连续执行 3 分钟、永久删除会话和撤销操作会分别播放 `turn on`、`send`、`good`、`usageOver3Hours`、`delete` 和 `undo`，约 3 秒后回到时段或默认表情。撤销包括历史回退、撤回排队消息和草图撤销。鼠标停留在桌宠上可触发 `jump`。自定义包按同名 GIF 匹配，缺少的动作跳过。空闲时默认优先 `sleep`；自动随机轮播不抽取上述六个业务动作，手动点击仍可随机切换全部表情。

导入时请等表情包切换完成再离开桌宠页。离开时仍在解码的文件不会保存。

**AI 编辑规则**：输入需求 → 填入对话草稿 → 检查并发送 → 回到桌宠页读取最近回复 → 预览并应用。只读取当前会话最后一轮已完成且允许显示的回答，不会回退到旧回复。草稿包含需求、表情名称和规则，不附带图片。已有草稿不会被覆盖。也可以在「JSON 接口」中查看或粘贴完整规则。只接受以下四个字段，`initial` 和 `clip` 使用当前包不含 `.gif` 的文件名，`windows` 最多 24 项。例如：

```json
{"automatic":true,"intervalSeconds":120,"initial":"sleep","windows":[{"from":"23:00","to":"07:00","clip":"sleepy2"}]}
```

## 快速开始

### 下载 Windows 安装包

当前版本为 [栖舟 v0.3.2](https://github.com/xxxxxxxxxxxxxxxxxxx20gex/codex-shell/releases/tag/v0.3.2)：下载
`xizhou_0.3.2_x64-setup.exe` 后按向导安装。当前版本已启用 Tauri Updater，但公开 Release 未进行 Windows Authenticode 代码签名，
Windows SmartScreen 可能在首次运行时显示提示；这是个人二开项目，不代表 OpenAI
官方产品或背书。

安装后也可以打开“设置 → 运行环境 → 检查并更新”。CS 会检查正式 Release 的签名更新，
发现新版本后下载并启动安装器，安装完成后自动重启应用。更新过程不会把 API Key 或会话内容
发送给 CS 自己的服务器；更新包来自项目配置的 GitHub Release 端点。

v0.3.1 已加入“设置 → 关于”（项目仓库链接），并提供每 24 小时最多一次的后台更新检查。有新版时设置入口显示小提示，不自动下载或安装；后台失败不弹窗，仍可手动检查。旧版需先手动升级到 v0.3.1，才能收到后续版本提醒。

### 运行已构建的桌面端

通过 `pnpm desktop:build` 构建的 Debug 程序位于：

```text
src-tauri/target/debug/xizhou.exe
```

双击即可启动，模型配置与安装包版本使用相同入口。

Debug、`pnpm tauri dev`、`cargo run` 和正式构建统一使用 `xizhou` 主程序名，不再使用 Debug 专用改名配置。`desktop:package` 与 `release:package` 在 Tauri 打包后统一安装器文件名，签名和更新清单引用新文件名；直接运行 `tauri bundle` 的原始安装器名称仍由兼容产品标识决定。用户数据位置不变。

构建脚本会停止当前仓库 `src-tauri/target` 下的运行进程以释放文件占用，执行前请结束 Debug 实例中正在进行的任务。已有快捷方式若指向旧文件名，需要改为上述新路径。

### 配置 GPT / DeepSeek

准备好对应服务商的 API Key，打开 **设置 → 模型渠道**，无需手动修改 TOML 配置：

| 接入方式 | 厂商选择 | Base URL |
| --- | --- | --- |
| OpenAI 官方 GPT API | OpenAI | `https://api.openai.com/v1` |
| DeepSeek 官方 API | DeepSeek | `https://api.deepseek.com` |
| 自建或第三方兼容网关 | 按所用模型选择 OpenAI 或 DeepSeek | 填写服务商提供的地址，需支持 Codex 使用的 Responses API |

1. 新增渠道，填写一个便于识别的名称、服务地址和 API Key；默认模型 ID 可选。
2. 保存并激活渠道，在对话输入区选择模型；推理强度等参数按模型支持情况调整。
3. 选择项目目录，发送第一条任务。以后可保存更多渠道，在渠道列表或对话高级设置中切换。

OpenAI 使用 Core 提供的模型目录，DeepSeek 使用随 CS 提供的目录；目录外模型可手动填写 ID。实际可用模型、图片输入和工具能力取决于服务商与模型，兼容网关仅支持 Chat Completions 并不足以接入。

保存会等待重启和参数同步完成；若提示“配置已保存，但运行状态同步失败”，请排除连接问题后重试保存。“测试连接”只检查 /models，不保证对话或工具可用。其他限制见 [模型配置状态](docs/status/model-config-status.md)。

渠道 API Key 只保存到 Windows Credential Manager，不写入项目文件、Session、日志或普通配置 JSON。

### 隐私与数据传输

CS 不会在后台主动向外部服务上传会话内容。只有当用户发送消息，或主动触发
需要智能体执行的操作时，CS 才会通过原版 `codex app-server` 与用户自行选择和配置的模型服务
或网关通信。CS 不提供内置网关，也不会把请求转发到 CS 自己运营的公共模型服务。

一次用户发起的任务中，请求可能包含：

- 用户输入的文本；
- 用户主动选择或粘贴的图片、文件及其内容；
- 当前工作目录和完成任务所需的相关文件内容；
- 工具调用结果、命令输出以及其他必要的执行上下文。

排队发送、Steer 引导、自动重试、上下文压缩，以及用户主动触发的 Plan、Goal、Review
或工具操作，都属于原任务的后续处理，可能继续产生发往所选模型服务的请求。具体请求的保留、
日志和处理方式取决于用户配置的模型服务或网关及其隐私政策，CS 无法替代该服务提供方作出承诺。

渠道 API Key 仅保存到 Windows Credential Manager，不写入仓库、Session 文件、普通配置文件或应用日志。
CS 不会将与功能无关的遥测数据上传到外部服务。

### 代码签名

Windows 安装包使用 Tauri Updater 的 minisign 更新签名校验；安装包本身
仍可能因未配置 Windows Authenticode 代码签名而触发
SmartScreen 提示。Tauri 更新签名与 Windows 代码签名是两套独立机制。签名私钥只保存在
本机安全目录或其他受控密钥存储中，不提交到仓库。

### 创建第一条对话

1. 点击“新建对话”；
2. 可选一个项目目录，不选时 CS 会创建当天的默认项目目录；
3. 在输入框发送任务；
4. 通过会话时间线查看多轮历史和文件变更，右侧可打开项目文件浏览器；
5. 需要继续其他工作时，新建或切换 Session，当前执行不会被其他 Session 覆盖。

输入框支持：

- 拖拽或粘贴图片、文件；
- 使用 `@` 引用工作区文件；
- 使用 `/` 打开 Skills、MCP、压缩、Plan、Goal、Review 等能力入口；
- 使用 `/绘图` 打开空白草图画布；也可以从本地图片预览中进入草图编辑，保存后作为图片附件加入草稿，不自动发送；
- 任务运行中默认 Queue；使用 `Ctrl/Cmd+Shift+Enter` Steer 当前任务。

### 在同一个项目里继续工作

- 在右侧“项目文件”浏览目录与预览文件；文件树菜单可将文件加入当前草稿、复制路径，或在资源管理器中定位。
- 在右侧“侧边聊天”临时讨论当前对话的已完成内容。侧聊使用只读权限，关闭后不会出现在历史列表中。
- 在输入区设置 Goal、发起 Plan 或 Review；这些操作走 Codex Core 接口。执行中的下一条消息可选择排队，或直接引导当前任务。
- 开发版中，代码审查只在当前会话运行。历史列表的蓝点表示未读；打开会话或在前台看到最新完成的回复后标为已读，也可以右键手动更改。

## 模型、权限与工作区

### 模型配置

CS 不强制绑定某一家模型服务，也不提供内置模型网关、公共 API 配额或代运营的中转服务。
用户需要自行准备并配置官方 API、OpenAI 兼容的自建网关或其他可信模型服务，并自行承担
该服务的费用、可用性和数据处理责任。模型可从目录选择或手动填写 ID，能力和可用参数优先读取 app-server
的模型目录。OpenAI 使用 Core 内置目录，DeepSeek 使用应用内置目录；尚无通用第三方专属参数编辑器。目录外自定义模型 ID 保留原值，可用性由服务端决定；文件模型目录配置暂不支持，详见 [模型配置状态](docs/status/model-config-status.md)。

### 权限策略

Composer 中的权限选择对应 app-server 的原生沙盒边界：

- 只读：适合分析和审查；
- 工作区写入：允许修改当前项目；
- 完全访问：允许执行更广泛的本机操作。

权限按会话独立生效。打开历史会话时显示内核返回的权限，切换模型、撤回编辑排队消息不会重设权限。菜单中受项目策略限制的选项不可选。修改权限影响后续回合，不会改变正在执行的回合，也不需要创建新会话。

### 默认路径与隔离

栖舟使用应用标识 `com.codexshell.desktop`，不会复用官方 Codex 的 `CODEX_HOME`：

- 应用配置：`%APPDATA%\com.codexshell.desktop`
- 本地数据：`%LOCALAPPDATA%\com.codexshell.desktop`
- 独立 CODEX_HOME：默认 `%USERPROFILE%\.codex-shell`
- 粘贴图片：`%USERPROFILE%\.codex-shell\attachments`；支持 PNG、JPEG、GIF、WebP、BMP 和 AVIF，单张不超过 20 MiB
- 默认项目目录：`%USERPROFILE%\Documents\Codex-Shell\YYYY-MM-DD`

用户可以在设置中指定其他绝对路径，但必须与官方 `%USERPROFILE%\.codex` 保持隔离。项目目录选择只改变新 Thread 的 `cwd`，不会复制项目或改变 Session 数据归属。

## 这是一个什么样的二开项目

CS 适合以下方向：

- 做一个个人品牌化的 Codex 桌面产品；
- 接入自有模型网关、企业模型目录或本地模型；
- 在不改动 Codex Core 的前提下重新设计工作流和 UI；
- 加入团队需要的 Skills、MCP 管理、审查流程或知识库入口；
- 将 app-server 的原生事件包装成更适合特定行业的操作面板。

建议的二开边界是：**Core 负责智能体语义，CS 负责产品体验，Tauri/Rust 负责本机能力**。新增功能优先复用稳定的 app-server v2 接口；不要在前端另起一套执行循环，也不要把密钥、模型路由或用户数据写入源码。

## 基于 Wiki 理念的开发模式

CS 采用“代码实现 + 仓库文档 Wiki”协同的开发方式。文档不是一次性说明书，而是
随着项目演进持续维护的知识入口；每次跨模块改动都应同步更新对应的当前状态，避免
实现、设计和使用说明逐渐分叉。

- `AGENTS.md`：长期架构边界、开发规则、安全约束和文档治理；
- `README.md`：面向使用者的稳定功能、安装和使用说明；
- `DESIGN.md`：统一的 UI 视觉与交互契约；
- `docs/status/`：各模块当前行为、风险、验证证据和下一步；
- `docs/decisions/ADR-*.md`：重要架构取舍及其原因；
- Git 分支、提交和 tag：完整历史与版本发布依据。

这种模式借鉴 Wiki 的可持续维护理念，但不引入额外的 Wiki 服务：文档与代码在同一
个仓库中审查、提交和发布，当前事实以源码、验证结果和唯一职责文档为准。

## 从源码运行

### 分支与版本

- `main`：个人项目的日常开发与稳定主线；
- `release/vX.Y.Z`：对应版本的冻结维护分支，和同名 Git tag 指向同一发布提交。当前版本见[下载 Windows 安装包](#下载-windows-安装包)。

日常改动在 `main` 完成并通过质量门禁，默认只构建 Debug。明确发布时才从 `main` 创建版本分支
和 tag，安装包与该 tag 保持一致。

环境要求：Windows、Node.js、pnpm、Rust、Visual Studio C++ Build Tools，以及可用的 `codex.exe` Runtime。

完整质量门禁还需要 Bun，用于内置高德地图 Skill 的离线脚本测试；CS 本身的构建不依赖 Bun。使用高德地图 Skill 的机器也需要单独安装 Bun。

### 换电脑继续开发

源码、脚本、协议类型和 UI 资源都在 Git 仓库中，换机时先克隆 `main`，再安装同样的
Node.js、pnpm、Rust、Visual Studio C++ Build Tools 和 WebView2 运行环境：

```powershell
git clone https://github.com/xxxxxxxxxxxxxxxxxxx20gex/codex-shell.git
cd codex-shell
pnpm install
pnpm runtime:stage
pnpm desktop:build
```

日常 Debug 开发不需要 signing key，也不需要 GitHub PAT。首次构建前必须运行 `pnpm runtime:stage`；
`desktop:build` 只自动准备 ripgrep，不会暂存缺失的 Runtime。暂存脚本按环境变量、官方 Codex
本地安装候选、PATH 和已暂存文件依次查找；如果 Runtime 在其他位置，先
设置 `CODEX_SHELL_RUNTIME` 指向 `codex.exe` 或其目录。Runtime 和 companion binaries
被 Git 忽略，不要从旧电脑直接提交到仓库。

只有在新电脑需要正式发布时，才通过安全介质复制无密码私钥到
`%USERPROFILE%\.tauri\codex-shell.key`（或使用 `-SigningKeyPath` 指定路径）。私钥是
Updater 的发布根凭证，不能上传到 GitHub、聊天记录或网盘公开链接；公钥已经写入
`src-tauri/tauri.conf.json`，不需要重新生成。发布权限使用 GitHub CLI 单独登录或配置
受控凭证，不要把 PAT 写进 remote URL、脚本或提交记录：

```powershell
gh auth login
pnpm release:package -Repository "xxxxxxxxxxxxxxxxxxx20gex/codex-shell" -Tag "vX.Y.Z"
```

如果还要保留本机的历史会话和设置，可另外备份 `%USERPROFILE%\.codex-shell`；这属于
运行数据，不是构建依赖，也不应作为项目源码提交。新机首次开发只需重新安装依赖、准备
可用 Runtime 并运行 Debug 构建即可。

```powershell
pnpm install

# 浏览器开发模式
pnpm dev

# Tauri 桌面开发模式
pnpm tauri dev
```

如果需要指定 Runtime，可以设置 `CODEX_SHELL_RUNTIME` 为 `codex.exe` 文件或其所在目录。相对路径按启动目录解析；未设置时，CS 会依次检查桌面端同目录的 sidecar 和系统 PATH，并验证为规范化绝对路径。

CS 开发构建和当前安装包均内置 ripgrep 15.2.0（`rg.exe`），无需用户另装。
CS 只为 app-server 及其子进程前置应用目录到 PATH，不修改系统 PATH，不依赖官方 Codex 的工具目录。
Tauri 开发和构建入口会自动准备并校验该工具，首次需要下载官方 Windows x64 包，之后使用已校验的本地副本。
网络受限时可先执行 `pnpm tools:stage -Proxy http://127.0.0.1:7897`；离线可用
`pnpm tools:stage -Source "C:\tools\rg.exe"`，仅接受相同官方版本及哈希。直接运行 Cargo 检查前也应先执行 `pnpm tools:stage`。
该代理参数只用于工具下载，不传入应用运行环境。缺少内置 `rg.exe` 时 CS 会明确要求重新构建或安装。

## 构建与质量验证

```powershell
pnpm typecheck
pnpm lint
pnpm test
pnpm test:amap
pnpm test:quality
pnpm build
pnpm rust:check
pnpm desktop:build
```

只有明确发布时才生成生产安装包；日常调试使用上面的 `pnpm desktop:build`。底层 bundle 入口为：

```powershell
pnpm desktop:package
```

该命令会先发现并暂存通过协议兼容门禁的 Runtime，再执行正式 Tauri bundle。NSIS 安装包位于
`src-tauri/target/release/bundle/nsis/`。Runtime 的
LICENSE/NOTICE 会随安装包一同带上；正式公开发布前仍应完成代码签名、第三方依赖
许可清单和干净 Windows 环境验收。

准备/更新 Runtime 和协议类型：

```powershell
pnpm runtime:stage
pnpm protocol:generate
pnpm runtime:probe-protocol
```

已发布的 v0.3.2 使用 `codex-cli 0.160.1`，当前源码对应 `codex-cli 0.177.4`。首次运行新内核前，请关闭栖舟并备份完整的独立 CODEX_HOME。
升级到改变协议的候选内核时，先保留同源旧 Runtime 文件组，再按以下顺序适配，不能跳过兼容门禁：

```powershell
pnpm protocol:generate -Runtime "C:\tools\candidate\codex.exe"
# 审查生成差异并适配调用方，然后运行完整质量门禁
pnpm test:quality
pnpm runtime:stage -Source "C:\tools\candidate\codex.exe"
pnpm runtime:probe-protocol
pnpm runtime:probe-upgrade "C:\tools\candidate\codex.exe" "C:\tools\previous\codex.exe"
pnpm desktop:build
```

`protocol:generate` 也可不传参数，使用已暂存内核重新生成；它会移除上游已经删除的生成类型。
升级探针仅使用临时 CODEX_HOME、假 Key 和本机模拟网关，第二个参数用于验证旧版历史迁移。
新版启动会调用 Core 的后台 legacy 历史迁移能力。首次运行升级后的开发版前，关闭使用同一
CODEX_HOME 的其他实例并备份整个目录；回退到旧安装器不等于回退数据，必要时应恢复备份。
迁移由官方 Core 处理，CS 不自行改写 rollout／SQLite；边界见 [历史迁移决策](docs/decisions/ADR-005-native-history-migration.md)。

Runtime 不要求与上一次 manifest 的完整版本号相同。暂存时会从同一来源复制主 Runtime
和 companion binaries，记录实际版本与 SHA-256，并检查 CS 当前依赖的 app-server
请求、通知和反向请求仍存在。协议新增能力不会自动改变 UI；如果生成类型发生变化，
请显式运行 `pnpm protocol:generate`，审查生成差异并完成完整回归测试。
生成和门禁均包含 CS 已使用的实验协议；这不代表 Runtime 的全部实验功能可用。
`runtime:probe-protocol` 使用隔离临时目录和本机模拟网关检查设置与队列，不使用真实密钥；
当前功能边界见 [协议状态](docs/status/protocol-status.md)。

个人开发者推荐使用本机打包并手动上传 Release。当前项目使用无密码的 Tauri signing key，发布时只需保管私钥文件；私钥本身仍不能提交仓库：

```powershell
pnpm release:package -Repository "OWNER/REPOSITORY"
```

私钥位于默认路径 `%USERPROFILE%\.tauri\codex-shell.key` 时无需额外参数；也可以显式指定：

```powershell
pnpm release:package -SigningKeyPath "C:\secure\codex-shell.key" -Repository "OWNER/REPOSITORY"
```

未传 `-Tag` 时，脚本从 `src-tauri/tauri.conf.json` 读取版本并生成 `vX.Y.Z`；显式传入的 Tag 必须与配置版本一致。发布前同步 package.json、Cargo.toml 与 Tauri 配置版本。

自定义 `-OutputDirectory` 请使用新的空目录。重复打包只允许覆盖同版本、资产齐全的专用目录；若目录混有其他文件或上次打包不完整，请另选空目录。

命令会暂存本机 Runtime、运行协议兼容门禁、构建签名 NSIS 安装包，并在
`release-artifacts/vX.Y.Z/` 生成三个必须上传到同一个 GitHub Release 的文件：安装器、`.sig` 和
`latest.json`。在 GitHub 创建与本次构建版本一致的 Tag/Release 并上传这三个文件后，已安装的旧版本
即可通过“检查并更新”自动发现、验签和安装新版本。换电脑时只需准备同版本 Runtime 和签名私钥、
Rust/Node 构建环境并重新执行该命令；用户端不需要任何额外配置。
这里的签名是 Tauri Updater 的 minisign 签名，不是 Windows Authenticode 代码签名；
安装器仍可能显示未知发布者，不能据此承诺消除 SmartScreen 提示。

脚本会校验主 Runtime、三个同源 companion binaries 和 `codex-cli` 版本。Runtime 不应放入仓库；公开分发前还必须
确认其许可证和再分发授权。签名私钥不提交 Git，换电脑时通过安全方式复制到新机器。

独立测试脚本统一放在 [tests/scripts](tests/scripts)；源码旁的 `*.test.*` 和 Rust 测试保持就地维护，方便复用模块夹具和类型。

## 项目文档

- [AGENTS.md](AGENTS.md)：架构边界、代码规范、安全规则和文档治理；
- [DESIGN.md](DESIGN.md)：UI 设计契约；
- [docs/README.md](docs/README.md)：状态文档、ADR 和文档地图；
- [docs/status/PROJECT_STATUS.md](docs/status/PROJECT_STATUS.md)：项目当前快照、风险和验证基线。

当前项目仍处于持续开发阶段。Skills 与 MCP 管理已接入，自动断线恢复仍待完善，多渠道仍需真实系统凭据与对话人工验收；官方远程目录、Codex 插件管理、OpenAI 账户与 Connector 登录不在当前个人 API Key 产品范围内。
