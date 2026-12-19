# 模型配置状态

- 模块职责：管理厂商渠道、模型目录、路由与对话参数；[凭据安全](credentials-status.md)负责密钥与配置失败补偿。
- 当前状态：OpenAI、DeepSeek、云驿和自定义网关按接入方式分组。渠道可增删、编辑、激活及测试连接，所有会话共用一个 `activeChannelId`。高级设置区分模型连接与回答偏好；视觉规范见 [DESIGN.md](../../DESIGN.md)。
- 最近变更：在渠道内选择多模型并指定默认项。保存模型与接口的对应关系，不缓存远端目录；使用见[配置说明](../../README.md#配置-gpt--deepseek)，取舍见 [ADR-006](../decisions/ADR-006-optional-model-bridge.md)。
- 当前接口：`ModelSettingsPanel`、`ProviderChannelsPanel`、`load_model_settings`、`save_model_settings(settings, expected, secretChange)`、`channel_secret_presence` 和 `test_channel_connection`。
- 最后更新：2026-12-20

## 目录与参数

- 主对话、[临时侧聊](workspace-thread-status.md#排队引导与临时侧聊)与[插件对话](../plugin-development.md#插件对话)共用模型目录、快捷选择器与回合参数映射。后两者的独立选择仅存内存，不更新主会话、渠道或权限。插件选择仅对当前页面和匹配的渠道生效，页面实际卸载后释放；临时切走已保留的编辑器不重置选择。
- [智能命名](../../src-tauri/src/app_server/thread_title.rs)仅为标题生成文本，不执行工具。`thread/sample` 会带上原会话上下文，因此由 Rust 向当前进程使用的原生地址或兼容组件单发 `/responses`，使用首轮模型、简短指令和首条消息最多 160 个字符，`max_output_tokens=96`，15 秒超时，不重试。密钥仅在后端读取。渠道不支持该请求或未返回完整标题时保留原预览。
- 默认 OpenAI 使用 Core 目录，DeepSeek 使用随包目录。通过 `modelProvider/list` 找到默认提供方，固定其 ID 分页读取 `model/list`（每页 100 项，最多 10 页）。默认提供方缺失或超限时报错，不用部分结果校准。目录接口不负责切换渠道或写入密钥。
- 选定网关目录时，[选择器](../../src/features/models/gatewayModels.ts)只展示已启用 ID。Responses 路由精确匹配 Core 元数据；其他路由不推断推理档位、图片或服务层级。旧会话回报已停用的模型不覆盖渠道选择。
- 原生 OpenAI 快捷 ID 及排序以 [channels.ts](../../src/features/models/channels.ts) 为准。按 `id` 或 `model` 忽略大小写匹配，优先保留 Core 元数据及 `hidden`；无原生条目时使用内置参数，不声明服务层级。列表仅隐藏已知旧系列，不删除已有配置或阻止手动输入。
- 空选择才采用目录默认项；目录外自定义 ID 保留原值。已知模型按目标能力校准推理强度和服务层级，不支持的 `priority`／`flex` 回退到 `default`。未取得目标目录时不清空层级、不展示其他渠道能力。无可选层级但已存非标准值时仍可重置。
- 只过滤 Core 对当前模型明确省略服务层级的通知；其他模型提示由[客户端](app-server-client-status.md)处理。

## 保存与切换

- 配置写入后同步失败，渠道列表显示「待同步」。本次运行内保留已写入的配置快照，可重新打开设置重试同步；成功后清除提示。修改地址、密钥或退出编辑会使旧连接测试结果失效。
- [连接测试](../../src-tauri/src/channel_probe.rs)只在用户点击时读取 `GET {base}/models`，20 秒、4 MiB、最多 1000 项；不跟随重定向、不探测推理。接受 2xx 有效 `data[].id` 或 `models[].slug`，不采纳远程提示词或工具。目录声明多个接口时依次优先 Responses、Chat、Claude、Gemini。无声明时在「更多模型」中手选，默认 Chat；手填 ID 默认 Responses。工具模型分列，不参与对话。
- 换密钥保留勾选项，改地址清空选择及输入的密钥并要求重新确认。重新获取时取消勾选不再列出的模型，取消编辑可保留原配置。启用的模型与默认 ID 一起校验并保存。
- 已打开的快捷选择器不会因切换模型或推理强度重复读取目录。高级设置保存时暂停弹窗的目录读取，由保存流程负责重启后的参数校准。
- 配置读取失败禁止保存和自动启动；首次读取持久化初始渠道 ID。读写拒绝 `catalog.file`。连接测试与启动都要求 HTTPS，仅 localhost、127.0.0.1、::1 允许 HTTP。
- [保存流程](../../src/features/models/useProviderSettingsSave.ts)拒绝并发保存，后端按预期配置检查冲突。切换激活渠道，或更改其地址、厂商、冗余度或密钥时需要重启；启停兼容组件或修改混合路由映射也需要重启。仅换同渠道模型、调整顺序、非激活渠道换密钥不触发重启。删除最后一个渠道只停止 Runtime。
- 需要重启时先检查运行中的 Thread 和主／侧聊提交，暂停新的执行请求。持久化后先提交 React 状态，再重启、校准目录并同步当前会话。切换期间忽略旧设置回流。失败保留编辑器和草稿；已落盘但同步失败时明确提示，重试仍执行所需重启。

## 风险与验证

- 已知问题：不支持并行多渠道、自动切换或渠道级代理。外部修改冲突需重启读取。`/models` 成功不代表 Responses 或工具可用，`model/list` 不提供完整冗余度及推理摘要能力。
- 下一步：待渠道授权后验证真实 Claude、Gemini 对话、图片回传及跨厂商长会话。
- 验证证据：2026-12-20，渠道编辑、换密钥、恢复旧会话与混合渠道免重启换模通过定向测试；真实与模拟范围见[多协议验证](testing-release-status.md#多协议验证)。2026-12-19，Vitest、Rust 单测及 Chrome 渠道布局专项覆盖改址后重新输入密钥、无效目录及限流提示。2026-12-13，默认提供方缺失、同提供方分页与隔离 Core 切换随包目录通过；2026-12-14，换模后三档权限保持通过。快捷排序、大小写去重、旧选择保留和服务层级回退有定向回归。[命名与侧聊换模专项](testing-release-status.md#对话与输入)使用本地服务，不代表收费渠道可用。
- 相关决策：[ADR-004](../decisions/ADR-004-model-provider-channels.md)。
