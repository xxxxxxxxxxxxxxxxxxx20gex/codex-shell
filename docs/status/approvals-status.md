# 审批状态

- 模块职责：接收 app-server 反向请求并让用户批准或拒绝 Shell、文件和权限操作。
- 当前状态：常规对话的三类审批、工具结构化问答与 MCP elicitation 已统一进入一个 Server Interaction Queue；新启动的 UI 默认使用“完全访问”。Core 的 `request_user_input_async` 会作为带 `questions` 的异步 AgentMessage 展示为对话内问答卡片，选项或自由输入提交后沿普通消息（运行中的回合沿 steer）回传。
- 最近变更：[临时插件对话](app-server-client-status.md#连接和消息归属)要求只读、禁网和 `never` 回执，匹配该线程的审批及结构化交互直接拒绝，不进入主队列。插件工具调用由宿主单独路由。
- 权限选择：打开权限菜单时按项目调用 `permissionProfile/list`，只开放 Core 明确允许的三个内置档位。新建或主动切换时传 `permissions`（`:read-only`、`:workspace`、`:danger-full-access`）与审批策略，不再手工合成沙箱。新建回执与请求的档位或审批策略不符时不发首条消息，保留草稿。侧聊单独要求只读、无网络、`never`，不满足时释放临时会话。
- 权限回显：新建、恢复、分叉使用响应中的 `activePermissionProfile`，旧会话无标识时按生效沙箱显示，自定义档位和外部沙箱不假冒只读。已有会话修改只由 `thread/settings/updated` 更新选择；拒绝时保留原显示。审批人独立于权限，完全访问预设使用 `never`。未提供自定义配置编辑器。
- 自动审批：消费 `autoApprovalReview` started/completed，只保留审查 ID、状态、风险、目标 Item 和时间。迟到的 started 不覆盖 completed。
- 当前接口：`ServerInteractionStore`、`ServerInteractionDialog`、`PermissionModeSelector` 和 `onReverseRequest`。
- 权限菜单：打开聚焦当前模式，方向键循环，支持 Home／End；Tab 关闭，Escape 或选择后焦点返回触发按钮。档位单选、自动审查独立勾选，不提供“永久允许”。外观见 [DESIGN.md](../../DESIGN.md)。

## 风险与验证

- 已知问题：自动审批只作为 Turn 中间过程摘要展示，不作为可审计的持久化审批记录；队列暂不显示每项来源 Session 的跳转入口。
- 下一步：增加来源 Session 定位和更友好的日期、日期时间等专用输入控件。异步问答的回复关联及历史恢复边界见 [时间线](timeline-status.md)。
- 验证证据：2026-10-23，审批组件与四尺寸权限菜单探针通过，未发送真实系统审批。Store、订阅和 reducer 测试覆盖非当前 Session 隔离、重复 started 去重、completed 合并及缺失 started 的容错。
- 定向验证：2026-12-14，禁用项与键盘导航、设置拒绝、跨会话恢复和首条消息权限不符回归通过；隔离 Core 探针验证三档、权限通知与模型切换。未实际执行受限写入或提权。
- 最后更新：2026-12-18
