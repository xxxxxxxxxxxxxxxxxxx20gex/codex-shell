# 栖舟 · xizhou

栖舟（xizhou）是面向个人开发者的 Windows 桌面智能体工作台。用自己的 API Key 接入 GPT、DeepSeek 或兼容网关，在同一个窗口里管理项目、发送任务、查看执行过程和文件变更。栖舟复用原版 `codex app-server`，不要求登录 ChatGPT，也不共用官方 Codex 的会话与设置。

[下载 Windows 版](https://github.com/xxxxxxxxxxxxxxxxxxx20gex/xizhou/releases/latest) · [配置模型渠道](#配置-gpt--deepseek) · [管理扩展](#管理扩展) · [从源码运行](#从源码运行) · [文档地图](docs/README.md)

[v0.4.0 安装版](docs/releases/v0.4.0.md)使用 Core 0.177.4。本文标注「源码版」的功能尚未随该安装包发布。升级前请备份完整数据目录。

## 快速开始

### 下载 Windows 安装包

从上方下载页选择 `xizhou_<版本>_x64-setup.exe`，按向导安装。Windows 中显示为“栖舟”，程序名是 `xizhou.exe`。新安装默认位于 `%LOCALAPPDATA%\xizhou`，升级复用已有安装目录。任务栏若仍显示旧名称，取消固定后从新的“栖舟”快捷方式重新固定。详见[安装兼容说明](src-tauri/installer/README.md)。

升级或首次切换到新内核前，结束任务，关闭共用同一数据目录的实例，备份完整的 [CODEX_HOME](#默认路径与隔离)。品牌改名不要求手工搬迁数据；Core 可能在后台迁移旧会话格式。降级安装器不会还原数据。

- **手动更新**：打开“设置 → 运行环境 → 检查并更新”。发现新版后会下载、验签并启动安装器。当前源码版需要先完成任务、处理待发消息并等待沙箱配置结束；下载完成前离开运行环境页会取消本次安装。
- **后台提醒**：从 v0.3.1 起，后台通常每 24 小时最多检查一次。新版只在设置入口提示，不自动下载安装。更早版本可手动更新到支持提醒的版本。
- **签名**：更新使用 Tauri Updater 的 minisign 签名；v0.4.0 没有 Windows Authenticode 代码签名，可能出现 SmartScreen 提示。栖舟不是 OpenAI 官方产品。

### 配置 GPT / DeepSeek

准备好对应服务商的 API Key，打开 **设置 → 模型渠道**，无需手动修改 TOML 配置：

| 接入方式 | 厂商选择 | Base URL |
| --- | --- | --- |
| OpenAI 官方 GPT API | OpenAI | `https://api.openai.com/v1` |
| DeepSeek 官方 API | DeepSeek | `https://api.deepseek.com` |
| 自建或第三方兼容网关 | 按所用模型选择 OpenAI 或 DeepSeek | 填写服务商提供的地址，需支持 Codex 使用的 Responses API |

1. 新增渠道，填写一个便于识别的名称、服务地址和 API Key；默认模型 ID 可选。
2. 保存并激活渠道，在对话输入区选择模型；推理强度等参数按模型支持情况调整。
3. 在“设置 → 运行环境”查看 Windows 沙箱。支持 MXC 的系统优先使用它，显示“已就绪”就不需要管理员配置。仅在显示“未配置”或“需要更新”时，点击“使用管理员权限配置”。无需将会话改为“完全访问”。

OpenAI 使用 Core 目录并补充栖舟快捷 ID，DeepSeek 使用随应用提供的目录。目录外可手动填写模型 ID。列出模型不代表服务商支持该模型、图片或工具；只支持 Chat Completions 的网关不能用于此对话渠道。

保存会等待重启和参数同步完成；若提示“配置已保存，但运行状态同步失败”，请排除连接问题后重试保存。“测试连接”只检查 `/models`，不保证对话或工具可用。其他限制见 [模型配置状态](docs/status/model-config-status.md)。

### 创建第一条对话

点击“新建对话”，选择项目目录。不选项目时，栖舟会创建当天的[默认工作目录](#默认路径与隔离)。

**首次发送前请检查输入框中的权限。** 应用启动时，新对话默认选择“完全访问”，可访问本机文件和网络，不再逐次请求批准。只想了解项目时可先选“只读”，需要修改项目时可选“工作区写入”。实际生效范围以[会话权限](#权限策略)为准。

输入框支持：

- 拖拽或粘贴图片、文件；
- 使用 `@` 引用工作区文件；
- 使用 `/` 打开 Skills、MCP、压缩、Plan、Goal、Review 等能力入口；
- 使用 `/绘图` 打开空白草图画布；也可以从本地图片预览中进入草图编辑，保存后作为图片附件加入草稿，不自动发送；
- 任务运行中按 `Enter` 排队发送。当前阶段允许引导时，可按 `Ctrl/Cmd+Shift+Enter` 把普通消息直接发给正在执行的任务。

入队失败可点「恢复编辑」。若显示「未确认」，先核对会话再发送，避免重复。可恢复副本只保留在本次运行期间，请在退出或切换数据目录前处理。

### 在同一个项目里继续工作

- 切换到其他会话不会中断当前执行。
- 在右侧“项目文件”浏览目录与预览文件；文件树菜单可将文件加入当前草稿、复制路径，或在资源管理器中定位。
- 右侧“侧边聊天”（`Ctrl+Alt+S`）只读，不写入历史。打开时继承主对话截至最近成功回合的上下文，没有成功回合则独立开始。返回或切换主会话会保留侧聊，最多 10 个；关闭侧聊、删除对应主会话、重置内核或退出应用会清理相应内容。
- **侧聊换模（源码版）**：点击侧聊输入框左下角的模型名，选择当前渠道的模型和推理强度，下一轮生效。默认跟随主对话，单独选择只影响当前侧聊，点「跟随主对话」即可恢复。
- 最后一轮只有一条用户消息时，可在任务结束后编辑并重新发送。此操作替换该轮历史，**不会撤销已写入磁盘的文件变更**。
- 代码审查只在当前会话运行。历史列表的蓝点表示未读；打开会话或在前台看到最新完成的回复后标为已读，也可以右键手动更改。

## 产品界面

### 窗口与阅读宽度

**界面动画（源码版）**：默认开启，不跟随 Windows 动画设置。在「设置 → 外观 → 界面动画」更改并保存，立即生效。关闭后，任务状态和计时仍会显示，桌宠播放不受影响。

**Windows 源码版**：点击主窗口右上角 × 或按 `Alt+F4` 会收起到系统托盘，保留草稿、悬浮桌宠和运行中的任务。托盘不可用时会最小化到任务栏。最小化按钮始终收起到任务栏。

再次启动栖舟，或左键点击通知区域的栖舟图标，即可恢复原窗口。Debug 和正式版分别唤醒各自的窗口。

要彻底退出，请右键托盘图标选择「退出栖舟」，或按住 `Shift` 点击 ×。这会停止执行核心及正在执行的任务。迁移或清理数据期间，请等待操作完成后再退出。

「预览宽度」按钮位于窗口右上角标题栏，紧邻最小化按钮左侧。选择标准（默认）、宽屏或铺满后自动保存，新对话、历史对话、输入框、技能和桌宠页共用该宽度，窗口变窄时自动收窄。右侧文件预览和侧聊不受影响。

桌面端默认最大化打开，保留任务栏和窗口控制按钮；可通过右上角“还原”或双击标题栏恢复普通窗口。普通窗口按当前显示器可用区域宽、高的 85% 居中，扣除任务栏并适配 Windows 缩放；最小尺寸为 900×640 逻辑像素，屏幕更小时以可用区域为上限。目前不记忆上次退出时的窗口大小，下次启动仍默认最大化。

普通窗口跨显示器或缩放变化时会更新最小尺寸，尽量保留手动调整后的大小和位置，仅在不符合新屏幕边界时调整；最大化或最小化状态下暂缓调整，恢复普通窗口后再处理。

### 回复与附件

当前界面采用 Studio Notebook。[v0.1.13 历史截图](docs/assets/product-showcase.png)仅演示过程折叠和图片预览。

回复中的本地文件链接、资源缩略图和文件变更条目可右键选择“复制绝对路径”；相对链接按当前会话项目解析，复制结果不包含行号。

回复中引用的本地图片、Markdown、PDF 和表格统一显示在“回复附件”：图片显示缩略图，文档显示紧凑文件行，可打开或在资源管理器定位。Markdown 反引号路径也会收集。过程资源默认折叠，展开后只显示文件行；同一路径不重复收集，不同路径的原图和预览仍分别保留。正文蓝色链接继续可点击。文件是否生成成功应以实际文件和工具结果为准。

### 会话命名

会话优先显示已保存的名称，否则显示首条消息预览。列表和顶部最多显示 60 个可见字符，悬停可查看完整名称，右键可手动重命名。

**智能命名（源码版）**：默认开启，可在「设置 → 个性化」关闭。新主会话首轮成功后，使用首轮渠道和模型生成短标题，每个会话最多额外请求一次，可能计费。纯附件、旧会话、分叉和侧聊不自动命名；失败不重试，手动改名优先。详见[发送的数据](#隐私与数据传输)。

### 历史与项目排序

点击左侧历史列表上方的时钟图标查看归档，再点收纳盒图标返回会话列表。聚焦按钮后也可按左右方向键切换。切换视图不会归档或恢复会话。

列表从上到下依次显示项目、置顶会话和普通对话。拖动项目标题可移动整个项目；拖动会话标题只调整同组内的会话，置顶会话单独排序。蓝线表示放置位置，按 `Escape` 取消；键盘聚焦标题后可按 `Alt+↑` 或 `Alt+↓`。归档视图不能排序。顺序按本机数据目录保存，重启保留，不移动磁盘文件。较旧的会话仍需“加载更多”才会显示。

右键项目标题可置顶、取消置顶或从侧栏移除。移除只隐藏该项目及其会话（含置顶和归档），不删除文件或中断任务。通过“添加项目”或在首页重新选择同一文件夹即可恢复。项目列表按本机数据目录保存，也可收录空项目。

普通对话平铺显示，不按后台的[日期目录](#默认路径与隔离)分组。

## 核心工作方式

```text
栖舟对话界面（Tauri + React）
        │  stdio JSON-RPC
        ▼
原版 codex app-server
        │
        ▼
你选择的模型网关 / 模型服务
```

智能体执行、工具调用、审批和会话持久化由原版 `codex app-server` 负责。[智能命名](#会话命名)是桌面端的独立文本请求，不运行工具，也不增加对话回合。

### 管理扩展

#### 技能

左栏“技能”可查看指令、安装和启停技能。安装内置技能时会请求 Core 默认关闭，以返回的实际状态为准；按需启用后，在对话中用 `/skills` 选择。更新应用不会覆盖已安装的副本。

- **更新随包技能**：打开「技能」，有差异且本地未改动时点「更新」。仅与当前应用随附的版本比较，不联网，不改启停状态。没有安装记录的旧副本会显示「更新…」，确认后才备份并替换，不会合并修改。显示「本地已修改」时不提供直接更新；如需换回随包版，请先保留自定义内容，再卸载、重装并按需启用。
- **恢复更新或卸载前的副本**：原目录保存在当前 [CODEX_HOME](#默认路径与隔离) 下的 `uninstalled-skills\原目录名-时间戳`，不会自动清理。退出应用，先将同名现有目录移出 `skills` 留存，再把需要的备份复制到 `skills\原目录名`，确保 `SKILL.md` 直接位于该目录中。重新打开应用，检查启用状态。

| 随包技能 | 使用条件 |
| --- | --- |
| 通用生图 `image-gen` | Python 3.11+、httpx 和 Pillow。安装或更新为「通用生图」后，用 `IMAGE_GEN_BASE_URL`、`IMAGE_GEN_API_KEY`、`IMAGE_GEN_MODEL` 配置默认渠道；协议和多渠道切换见[配置与调用](bundled/skills/image-gen/references/cli.md)。支持参考图，不支持遮罩；[纯色背景抠图](bundled/skills/image-gen/references/cli.md#本地透明处理)无需密钥。 |
| 高德地图 `amap` | [地点和路线](bundled/skills/amap/references/examples.md)需要 PATH 中的 Bun 和高德 Web 服务变量 `AMAP_MAPS_API_KEY`，配置后重启应用。[行程图](bundled/skills/amap/references/travel-map.md)另需 Python 3、Pillow 和中文字体。 |
| 项目文档管理 `project-management-docs` | 建立或整理文档导航、交接资料，随项目变更同步记录，不在后台自动执行。 |
| 项目文档质量治理规范 `project-doc-audit`（源码版） | 对照代码和实际生效状态，检查过期、重复或矛盾的说明。要求「审查」时只报告问题与依据；明确要求「整理」时才在指定范围内修订。 |
| 凭证管理 `local-credential-memory` | 按授权使用独立的**明文文件** `%USERPROFILE%\.codex-shell-credentials\credentials.toml`，可用 `CS_CREDENTIAL_MEMORY_PATH` 指定位置。请限制文件访问权限。临时使用不等于保存；删除本地记录不会撤销服务端密钥。不会导出渠道密钥或自动读取官方 Codex 凭证。 |
| 栖舟文档 `cs-docs` | 在“系统”组安装、启停和卸载，其余随包技能在“栖舟内置”组。 |

个人技能可从本地目录安装。项目和管理员技能显示在“系统”组，不提供卸载入口。办公能力等请安装独立技能及其依赖，栖舟不管理 Core 插件市场。

#### MCP 服务器

- 在 Composer 的 **MCP** 面板添加、编辑、启停或删除用户级服务器，支持 stdio 命令、JSON 参数数组、环境变量引用及 HTTP。原配置中未编辑的工具策略等字段会保留；项目或管理员层配置不会被此表单删除。
- HTTP 接入使用 Streamable HTTP：远程地址要求 HTTPS，仅本机回环地址允许 HTTP；旧的远程 HTTP 配置仍可禁用或删除，启用前需改为 HTTPS。Bearer Token 输入后保存到 Windows Credential Manager，普通配置只写环境变量名。新增或更换 Token 后，等待任务结束，在“设置 → 运行环境”重启使其生效；不会自动中断当前任务。stdio 服务的密钥可通过系统环境变量引用。
- 保存期间 MCP 面板暂时禁止关闭；刷新保留草稿及原编辑版本，出现配置冲突时需返回列表重新编辑。配置／凭据处理完成但重载失败时，可点击“刷新”重试；凭据保存失败需重新编辑输入 Token，删除凭据失败可在确认框重试。

MCP 的 reload、OAuth 和已配置服务器可能主动连接各自服务端；这些通信独立于模型请求。

### 可选桌宠

打开左侧「技能」下方的 **桌宠**，可选择「窗口内」「桌面悬浮」或「关闭」。

源码版可在[精灵图 · AI 制作](src/features/desktopPet/README.md#精灵图与-ai-制作)点「试用小白」预览从工作到入睡、唤醒的连续动作，也可试用小海豹、从立绘或 GIF 制作精灵图。选帧可设置循环区间，分段和时长随 PNG 导出。转换在本机完成；AI 制作指令需自行粘贴到生图会话，插件不自动调用收费渠道。

- **v0.4.0 安装版**：将有权使用的原版 GIF 放入 `%LOCALAPPDATA%\com.codexshell.desktop\plugins\desktop-pets\源码\assets`，在素材为空时点击「重新读取」。最多 32 个，每个不超过 256 KiB、1024×1024 像素。没有「导入 GIF」按钮。
- **当前源码构建**：内置 75 个精选动作，无需联网或导入。可按角色、场景或关键词筛选，也可拖入自己的 GIF 或导入文件夹。右键悬浮桌宠可换动作、临时固定动作、显示栖舟或只关闭桌宠。详见[桌宠使用与配置](src/features/desktopPet/README.md#使用与配置)。

**桌宠致谢**：感谢 [remake1026/desktop-pets](https://github.com/remake1026/desktop-pets) 分享桌宠交互与时段设计，感谢 [n0tssss/maltese-gif](https://github.com/n0tssss/maltese-gif/tree/49319d2467d0f5211ac18883b7d701370141bb88) 整理表情包。[内置 GIF](bundled/desktop-pets) 仅供非商业使用，「线条小狗 / Maltese」角色、美术及 GIF 版权归 Moonlab Studio 和 Myeongmi Lee 所有。详见[原始版权与使用说明](licenses/MALTESE-NOTICE.txt)。

### 隐私与数据传输

对话由 `codex app-server` 发往你配置的模型服务或网关，不经栖舟自营的模型服务转发。

开启[智能命名（源码版）](#会话命名)时，栖舟后端另向首轮渠道的 `/responses` 发送简短指令和首条消息中最多 160 个字符的文本，不附带图片、附件内容、历史或模型回复。该请求可能单独计费。

一次用户发起的任务中，请求可能包含：

- 用户输入的文本；
- 用户主动选择或粘贴的图片、文件及其内容；
- 当前工作目录和完成任务所需的相关文件内容；
- 工具调用结果、命令输出以及其他必要的执行上下文。

排队发送、Steer 引导、自动重试、上下文压缩，以及用户主动触发的 Plan、Goal、Review
或工具操作，都属于原任务的后续处理，可能继续产生发往所选模型服务的请求。具体请求的保留、
日志和处理方式取决于用户配置的模型服务或网关及其隐私政策，栖舟无法替代该服务提供方作出承诺。

对话渠道 API Key 仅保存到 Windows Credential Manager，不写入仓库、Session 文件、普通配置文件或应用日志。生图使用独立的环境变量，向所选渠道提交提示词和指定的参考图，输出图片旁的 JSON 会记录提示词和输入路径，分享前请检查内容。「通用生图」未指定渠道且未配置默认生图变量时，仍兼容旧版的 `TUZI_API_KEY` 和 `TUZI_BASE_URL`。

## 模型、权限与工作区

### 模型配置

多个会话共用一个激活渠道。等所有任务和提交结束后，可在渠道列表或对话高级设置中切换，应用会重启执行核心。每个渠道可保存独立参数，模型调用费用由对应服务商收取。模型选择和连接测试见[配置 GPT / DeepSeek](#配置-gpt--deepseek)。

### 权限策略

Composer 中的权限选择对应 app-server 的原生沙盒边界：

- 只读：适合分析和审查；
- 工作区写入：允许修改当前项目；
- 完全访问：允许执行更广泛的本机操作。

权限按会话独立生效。打开历史会话时显示内核返回的权限，切换模型、撤回编辑排队消息不会重设权限。菜单中受项目策略限制的选项不可选。修改权限影响后续回合，不会改变正在执行的回合，也不需要创建新会话。

### 默认路径与隔离

| 用途 | Windows 默认位置 |
| --- | --- |
| 应用设置 | `%APPDATA%\com.codexshell.desktop` |
| 本地应用数据 | `%LOCALAPPDATA%\com.codexshell.desktop` |
| 会话、技能及 Core 数据（CODEX_HOME） | `%USERPROFILE%\.codex-shell` |
| 粘贴图片与草图 | 当前 `CODEX_HOME` 下的 `attachments`；支持 PNG、JPEG、GIF、WebP、BMP 和 AVIF，单张上限 20 MiB |
| 未选项目时的工作目录 | Windows 系统“文档”目录下的 `Codex-Shell\YYYY-MM-DD`，随系统目录重定向 |

这些旧标识用于兼容已有数据，请勿按程序名批量改名。选择项目只改变新会话的工作目录。数据目录不能与官方 `%USERPROFILE%\.codex` 重叠。

**普通对话工作目录（源码版）**：在“设置 → 运行环境 → 普通对话工作目录”点击“更改位置”，选择本机文件夹，例如 `D:\Workspaces`。栖舟按日期创建子目录，原有对话仍打开原路径，自选项目和内核数据存储不变。点击“恢复默认”可改回系统文档目录。两种操作都不搬迁或清理文件。请勿选择内核数据目录、其子目录或上级目录。磁盘不可用时可重新选择或恢复默认。

打开“设置 → 运行环境 → 数据存储”查看位置和分类用量（文件大小，非磁盘分配大小）。结束任务、处理待发内容并彻底退出其他栖舟实例（包括托盘中的实例），再点“更改位置”。

- **迁移现有数据**：选择本机只有你能访问的空文件夹，例如 `D:\栖舟数据`，确认后将副本写入其下的 `Xizhou`。对话、归档、粘贴图片、技能及配置随目录复制，可能包含敏感文件。校验后才切换，原目录保留作备份，**不会自动腾出原盘空间**。外部项目文件不搬迁。
- **清理原目录（可选）**：确认新目录的会话和图片正常后，在「数据存储」中点击「清理原目录」，先查看原路径、重复文件数量和大小。选择「保留备份」或关闭不会删除。选择「永久清理」仅删除与新目录逐一核对一致的旧会话文件、归档和粘贴图片，**不进回收站，原目录不再是完整备份**。配置、技能、数据库和无法核实的文件保留。每次最多 1,024 个，剩余文件可再次检查。仅在能核实迁移来源时显示；旧版迁移仅支持从默认目录迁出的情况。
- **仅切换目录／恢复默认**：直接使用目标位置的记录，不合并、不同步。切回备份也不会带回迁移后新增的消息。请只选择可信目录。

切换会重启已连接的执行核心。沙箱、按目录保存的 MCP 凭据、技能开关和侧栏偏好需重新核对。目录里的链接、占用中的文件或不支持的索引可能阻止迁移。中途退出留下的未完成副本不能直接启用，请从原目录重新迁移到新的空文件夹。

## 从源码运行

日常开发使用 `main`。Windows 需要 Node.js、pnpm、Rust、Visual Studio C++ Build Tools、WebView2 以及同源的 `codex.exe` 与三个配套程序。Runtime 二进制不在 Git 中。Debug 构建不需要发布私钥。

### 换电脑继续开发

先结束本仓库 Debug 实例中正在进行的任务。`desktop:build` 会停止本仓库 `src-tauri/target` 下的进程以释放文件占用。

```powershell
git clone https://github.com/xxxxxxxxxxxxxxxxxxx20gex/xizhou.git
cd xizhou
pnpm install
pnpm runtime:stage
pnpm desktop:build
```

### 运行已构建的桌面端

直接运行 `src-tauri/target/debug/xizhou.exe`，无需安装。`pnpm desktop:build` 每次覆盖这个固定路径，任务栏只需固定这一个程序。调试界面可用 `pnpm dev`；调试完整桌面端用 `pnpm tauri dev`。首次运行新内核前先按[升级说明](#下载-windows-安装包)备份数据，Debug 默认与安装版使用相同的数据目录。

首次构建必须先暂存内核，`desktop:build` 只自动准备 ripgrep。临时指定来源可用 `pnpm runtime:stage -Source "C:\tools\candidate\codex.exe"`。`CODEX_SHELL_RUNTIME` 还会影响实际启动；[暂存与运行时的查找顺序](docs/status/runtime-status.md#内核来源)不同。

Tauri 开发与构建会准备并校验 `rg.exe`，无需修改系统 PATH。网络受限时可用 `pnpm tools:stage -Proxy http://127.0.0.1:7897`，离线可用 `pnpm tools:stage -Source "C:\tools\rg.exe"`（须匹配固定版本和哈希）。代理只用于此次下载。直接调用 Cargo 前先运行 `pnpm tools:stage`。

## 构建与质量验证

从仓库根目录运行 `pnpm test:quality`。完整门禁额外需要 Bun，用于高德离线测试；日常桌面构建不需要 Bun。单项检查和浏览器探针见[测试脚本说明](tests/scripts/README.md)。质量门禁不生成桌面程序，需单独执行 `pnpm desktop:build`。`pnpm rust:check` 和完整门禁共用仓库内的 `.codex-shell-cargo-check/` 缓存，停止检查后可删除，下次运行会重新编译。

### 升级内核

先保留旧版完整文件组。若候选版本改变生成类型，先执行下面的生成和适配步骤，再暂存同一候选；仅兼容更新无需重新生成。`protocol:generate` 会同步生成目录并移除上游已删除的类型，不会替换内核。

```powershell
pnpm protocol:generate -Runtime "C:\tools\candidate\codex.exe"
# 审查生成差异并适配调用方后继续
pnpm test:quality
pnpm runtime:stage -Source "C:\tools\candidate\codex.exe"
pnpm runtime:probe-protocol
pnpm runtime:probe-upgrade "C:\tools\candidate\codex.exe" "C:\tools\previous\codex.exe"
pnpm desktop:build
```

上述两个探针使用隔离目录与本机模拟网关，旧版参数用于验证历史迁移。暂存时检查协议兼容性，记录实际版本和哈希；通过门禁不代表新增能力已经接入。见[协议状态](docs/status/protocol-status.md)与[历史迁移决策](docs/decisions/ADR-005-native-history-migration.md)。

### 发布 Windows 安装包

仅在明确发布时执行。同步 `package.json`、`src-tauri/Cargo.toml` 和 `src-tauri/tauri.conf.json` 的版本，运行 `cargo check --manifest-path src-tauri/Cargo.toml` 后核对并一并提交 `src-tauri/Cargo.lock` 中的应用版本变更。核对授权与[随包许可](licenses/README.md)，按[分支与发布规则](AGENTS.md#git-交付约定)准备对应发布提交。普通 `pnpm desktop:package` 只准备 Tauri 安装包，不能替代签名更新流程。

```powershell
# 在工作区干净、HEAD 为候选发布提交时执行
$releaseCommit = git rev-parse --verify HEAD
if ($LASTEXITCODE -ne 0) { throw '无法确定候选发布提交' }
pnpm release:package -Repository "xxxxxxxxxxxxxxxxxxx20gex/xizhou"
if ($LASTEXITCODE -ne 0) { throw '打包失败，停止发布' }
git diff --exit-code $releaseCommit -- bundled/runtime-manifest.json
if ($LASTEXITCODE -ne 0) { throw '无法确认 Runtime 与候选提交一致，停止发布' }
pnpm release:verify
if ($LASTEXITCODE -ne 0) { throw '资产验证失败，停止发布' }
```

- `release:package` 会重新暂存 Runtime，按 Tauri 配置推导 `vX.Y.Z`；显式 `-Tag` 必须匹配。签名文件按 `-SigningKeyPath`、`TAURI_SIGNING_PRIVATE_KEY_PATH`、`%USERPROFILE%\.tauri\codex-shell.key` 的顺序定位。脚本使用无密码签名，私钥须受控保管并独立备份，不得提交或上传。
- 默认输出到 `release-artifacts/vX.Y.Z/`。自定义 `-OutputDirectory` 请使用新空目录，只有同版本三件资产齐全的专用目录允许复用。验证自定义目录时将其作为 `pnpm release:verify` 的参数。
- **上传前核对版本**：上面的 `git diff` 比对打包后的清单和候选提交。若有差异，先核实[内核来源](docs/status/runtime-status.md#内核来源)；若采用新内核，完成[升级回归](#升级内核)并提交新清单，再从新的候选提交重新打包。不要只还原清单或沿用旧产物。发布分支和标签必须指向通过验证的提交。
- `release:verify` 对照工作区清单验证本机构建目录 `src-tauri/target/release` 中的 Runtime 哈希，并验证安装器签名和更新清单。它不比对 Git 提交、不解包安装器，也不能替代安装升级测试。
- 本地验证通过后，手动将安装器、同名 `.sig` 和 `latest.json` 上传到同一 GitHub Release，核对下载地址和更新清单。打包、提交或创建标签本身都不代表用户已收到更新。

## 项目文档

开发前先读 [AGENTS.md](AGENTS.md)，修改 UI 还需阅读 [DESIGN.md](DESIGN.md)。按问题查阅[文档地图](docs/README.md)，跨模块交接看[项目总状态](docs/status/PROJECT_STATUS.md)。
