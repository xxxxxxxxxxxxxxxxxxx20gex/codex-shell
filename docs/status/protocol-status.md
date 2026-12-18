# 协议与生成类型状态

- 模块职责：维护 app-server v2 调用面、生成类型和兼容门禁。
- 当前状态：[生成类型](../../src/generated/app-server)与 `codex-cli 0.177.4` 的 `generate-ts --experimental` 对齐。初始化声明 `experimentalApi: true`，实验已读接口仅通过协议客户端调用。核对可用能力看源码实际调用和探针结果，不以生成文件数量判断；公开包见[测试与发布](testing-release-status.md#最近发布)。
- 最近变更：仅[临时插件对话](app-server-client-status.md#连接和消息归属)使用实验字段 `thread/start.dynamicTools` 和反向请求 `item/tool/call`，复用已有生成类型与初始化能力声明，不改 Core。动态工具列表不是内核全部工具的白名单。
- 权限与历史：通过 `permissionProfile/list`、`permissions`、`activePermissionProfile` 和 `thread/resume.initialTurnsPage` 同步。命名权限不能和 `sandbox` / `sandboxPolicy` 混传。见[审批](approvals-status.md)和[项目与线程](workspace-thread-status.md)。
- 生成流程：`pnpm protocol:generate -Runtime <候选 exe>` 先在临时目录完整生成，再同步生成目录并移除候选已删除的生成文件；不替换 Runtime。完成适配及回归后，`pnpm runtime:stage -Source <同一候选 exe>` 检查源码实际调用／订阅及全部现有生成文件，不提供跳过门禁选项。
- 历史语义：真实分页、回退、分叉与冷恢复已由隔离探针验证。`turn/start` 返回并不保证首轮已经持久化，探针需等待模拟网关收到请求后再验证运行中历史；此前将即时 `list_turns is not supported yet` 一概视为版本不支持分页的结论不再成立。Shell 只对明确的未持久化／历史不可读错误尝试原生读取或恢复，不把网络等任意失败隐藏成全量历史降级。
- 实验边界：为保留 legacy 会话编辑能力，在 Rust 启动参数中开启官方 `background_paginated_rollout_migration`；参数单测、CLI 迁移和启动后台迁移均有真实隔离证据。数据格式与回退边界见 [ADR-005](../decisions/ADR-005-native-history-migration.md)。
- 已知问题：`turn/settings/update` 默认仍受 `step_model_switching` 限制，不能承诺当前运行回合立即换模；Core 会为栖舟主动开启的迁移实验参数发送一次开发功能提示，栖舟精确过滤该已知提示，其他 warning 仍进入诊断；AST 门禁只覆盖字面量调用，不能替代真实协议探针。无 CI 门禁。
- 产品边界：`ThreadAttachment` 是 JSON 元数据接口；栖舟仍使用隔离 CODEX_HOME 中的本地图片存储，不假定 Core 会管理图片文件回收。账户、Gateway OAuth、Connector、插件市场及实时音频不接入。
- 验证证据：2026-12-18，104 处字面量调用与订阅检查及缺失通知拒绝测试通过；隔离 Core 0.177.4 与模拟网关完成动态工具往返。真实模型及其余回归范围见[测试与发布](testing-release-status.md)。
- 下一步：真实 WebView2 的历史编辑与大型旧库迁移验收，再单独评估运行回合模型切换。
- 相关决策：[ADR-003：Runtime 兼容更新](../decisions/ADR-003-compatible-runtime-updates.md)。
- 最后更新：2026-12-18
