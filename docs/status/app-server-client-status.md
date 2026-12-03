# app-server 客户端状态

- 模块职责：维护双向 JSON-RPC 请求、响应、通知和反向请求。
- 当前状态：第一、第二阶段高优先级 v2 能力已接入，包括完整 Thread 生命周期、统一反向交互、原生模型目录、Review、Steer、Fork、归档恢复、只读读取、Thread 订阅释放、文件系统 watch，以及 `UserInput` 的本地图片和文件引用输入。
- 最近变更：剪贴板图片通过 Tauri 保存到隔离 CODEX_HOME 的 `attachments` 目录，再作为原生 `localImage` 输入发送；仅接受 PNG、JPEG、GIF、WebP、BMP 和 AVIF，单张上限 20 MiB。图片/PDF 预览增加 20 MiB Data URL 上限，Thread 项目变更通过权威 `thread/read` 同步。客户端已适配新 Runtime 的 MCP userVerification elicitation：API Key 模式显示不可用原因并允许拒绝，不伪造 OpenAI 账户验证。历史分页、contextCompaction 和生成协议边界见 [协议状态](protocol-status.md)。
- 当前接口：基础连接、带代际的 Tauri Transport、Thread/Turn、文件、Skills、MCP、模型、Review、压缩、Goal、Windows Sandbox、完整 Item 流、运行提示和 stderr 日志均通过兼容门禁 Runtime 的生成类型适配；侧边聊天复用 `thread/fork`/`thread/start`、`turn/start` 和同一连接，不增加自定义 app-server 方法。附件预览按需复用稳定 `fs/readFile`；剪贴板图片由 Tauri `save_pasted_image` 保存到隔离 CODEX_HOME 的 `attachments` 目录，再作为原生 `localImage` 输入发送。
- 已知问题：粘贴图片为保证历史 Session 路径仍可读取而持续保存在 CODEX_HOME，目前没有自动清理入口。尚未实现自动断线重连和请求级取消。远程目录、Account、Plugin/Marketplace 管理、Hooks、Realtime 和 Feedback 不属于 CS 产品范围。
- 升级适配：0.159.2 删除的 rollback RPC 已清理；普通分叉使用 metadata-only 响应后分页读取；revert 复用响应及 cursor，并合并本地主动回退与通知加载。分页历史 hydration 已独立为 Core 适配模块；删除本地队列执行兜底及按客户端函数存在性判断 Runtime 能力的分支，Thread 清理也会使原生队列在途结果失效；网络失败保持可见，legacy 历史恢复保留。图片输入 `fileId` 从历史及队列恢复到草稿后仍按原生格式发送，不请求托管文件下载、不暴露新账户能力。
- 下一步：优先增加断线后的可控恢复，保持 Skills 和 MCP 的薄管理边界。
- 验证证据：2026-10-02；Rust 定向测试覆盖受支持格式、未知 MIME、无效 Base64 和编码长度上限；前端输入测试覆盖持久化本地图片路径转为 `localImage`，MCP 交互测试覆盖 userVerification 的明确拒绝响应。订阅测试继续覆盖 Thread settings/Goal 权威通知、主/侧聊天隔离和过程事件过滤；队列清理代际和 Core 分页 hydration 也有回归覆盖。
- 相关决策：[ADR-001：使用原版 Codex app-server](../decisions/ADR-001-unmodified-codex-app-server.md)。
- 模型提示消费：Core 找不到模型元数据但已采用默认值的固定通知不进入工作台横幅及其计数，包括后台会话和切换模型期间收到的通知；模型不存在或请求失败仍按原路径显示。重路由、验证与安全缓冲提示按 Thread/Turn 隔离；主对话只显示当前 Thread 的模型提示，其他会话仍可在诊断列表查看来源。安全缓冲不按普通警告计时消失；Core 解除、回合结束、终止错误或 Thread 关闭时清除对应缓冲，Runtime 停止时清除会话提示。普通警告的自动消失与手动关闭保持不变。
- 定向验证：2026-10-08；新增模型提示回归覆盖跨会话同文案去重、切换会话可见性、长时间缓冲、解除、回合结束、可重试／终止错误、关闭和进程停止；完整质量门禁通过（403 项前端、34 项高德、51 项 Rust 测试，1 项交互测试忽略），Debug 构建及 0.160.1 同源哈希校验通过。未触发真实网关的安全缓冲或模型重路由。
- 侧聊事件所有权：`codex-shell-side-chat` 不登记到主线程的自动退订集合，仍参与全局运行状态跟踪；消息增量、过程事件及生命周期通知按 Thread ID 分发到所有保留侧聊的独立 reducer，包含当前隐藏侧聊；无关 Thread 不进入侧聊。主会话删除通知同时清理对应侧聊，与删除 RPC 成功回调幂等协作；归档不清理。跨主会话续聊与迟到响应验证见 [项目与线程](workspace-thread-status.md)。
- Steer 确认：2026-10-14，主会话和侧聊为每次引导分配唯一 `clientUserMessageId`，前端占位由原生用户消息的 `clientId` 确认；不修改 Core 调度和重试策略。真实 Core 0.160.1＋本机模拟网关已验证延迟回答期间提交、事件回传 ID 和历史持久化 ID；未使用收费网关。
- 最后更新：2026-11-03
