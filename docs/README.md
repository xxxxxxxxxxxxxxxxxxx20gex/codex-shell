# 栖舟文档地图

本目录只保存未来开发需要持续维护的项目知识。文档职责和同步门禁以 [AGENTS.md](../AGENTS.md) 为准；本页只提供导航和最小格式，不建立第二套规则。

## 从任务开始

- 安装、配置或恢复数据：[快速开始](../README.md#快速开始) · [默认路径与隔离](../README.md#默认路径与隔离) · [Windows 安装兼容](../src-tauri/installer/README.md)。
- 换机开发、更新内核或准备发布：[从源码运行](../README.md#从源码运行) · [升级内核](../README.md#升级内核) · [发布 Windows 安装包](../README.md#发布-windows-安装包)。
- 接手跨模块工作：[项目总状态](status/PROJECT_STATUS.md)。核对某项能力是否已交付时，分开看[全量门禁结果](status/PROJECT_STATUS.md#完整验证基线)、[专项覆盖与限制](status/testing-release-status.md#专项覆盖与边界)和[发布记录](status/testing-release-status.md#最近发布)。
- 修改界面：先读 [DESIGN.md](../DESIGN.md)，再查对应模块和[测试脚本](../tests/scripts/README.md)。设计方案不是验收记录。
- 开发内置 UI 插件：[通用开发规范与接入示例](plugin-development.md) · [公共类型](../src/plugins/api/index.d.ts)。插件功能文档：[桌宠](../src/features/desktopPet/README.md)。

## 当前状态

| 排查主题 | 先读哪份文档 |
| --- | --- |
| 进程启动、内核来源、数据目录 | [Codex Runtime](status/runtime-status.md) |
| RPC、事件订阅、连接重置 | [app-server 客户端](status/app-server-client-status.md) |
| 生成类型、实验能力、兼容门禁 | [协议与生成类型](status/protocol-status.md) |
| 渠道切换、参数、密钥保存和失败补偿 | [模型配置](status/model-config-status.md) · [凭据安全](status/credentials-status.md) |
| 项目分组、历史回执、队列、侧聊、文件预览 | [工作区与线程](status/workspace-thread-status.md) |
| 消息顺序、编辑、问答、附件和文件统计 | [任务时间线](status/timeline-status.md) · [Diff 与文件变更](status/diff-status.md) |
| 权限、审批、反向请求 | [审批](status/approvals-status.md) |
| 斜杠命令、Skills 与 MCP | [智能体命令与扩展能力](status/agent-capabilities-status.md) |
| 桌宠等内置 UI 插件、窗口、设置、草图 | [桌面 UI 壳](status/ui-shell-status.md) |
| 质量门禁、专项证据、未验收项、发布资产 | [测试与发布](status/testing-release-status.md) |

## 重要决策

- [ADR-001：原版执行核心的选型背景](decisions/ADR-001-unmodified-codex-app-server.md)（历史决策，已由 ADR-003 替代；现行职责见[架构边界](../AGENTS.md#架构边界)）
- [ADR-002：隔离栖舟的运行数据与凭据](decisions/ADR-002-isolated-runtime-data.md)
- [ADR-003：允许通过协议门禁的 Runtime 兼容更新](decisions/ADR-003-compatible-runtime-updates.md)
- [ADR-004：以厂商分组的渠道承载模型路由](decisions/ADR-004-model-provider-channels.md)
- [ADR-005：使用 Core 原生迁移保留旧会话编辑](decisions/ADR-005-native-history-migration.md)
- [ADR-006：按需启用混合渠道协议转换](decisions/ADR-006-optional-model-bridge.md)

## 配套资料

- [v0.4.0 更新说明](releases/v0.4.0.md)：内核升级、数据迁移与清理、Windows 沙箱及技能更新。
- [v0.3.2 更新说明](releases/v0.3.2.md)：Windows 名称统一、拼音安装目录及升级边界；发布验证见测试与发布状态。
- [v0.3.1 更新说明](releases/v0.3.1.md)：关于页、低频更新提醒和升级说明。
- [v0.3.0 更新说明](releases/v0.3.0.md)：栖舟品牌、Studio Notebook 和安装兼容边界。
- [随包许可证说明](../licenses/README.md)：Runtime、companion 和 ripgrep 的许可归属。
- [模型渠道后续目标](../design-plans/model-channels-v1.md)：尚未实施范围，不表示已完成能力。
- 随包 Skill：[栖舟文档](../bundled/skills/cs-docs/SKILL.md) · [项目文档管理](../bundled/skills/project-management-docs/SKILL.md) · [项目文档质量治理规范](../bundled/skills/project-doc-audit/SKILL.md) · [凭证管理](../bundled/skills/local-credential-memory/SKILL.md) · [生图](../bundled/skills/image-gen/SKILL.md) · [高德地图](../bundled/skills/amap/SKILL.md)。[安装与更新](../README.md#技能)不依赖官方 Codex 的技能目录。

## 模块状态模板

现有状态文档保持短小，并使用以下字段：

```markdown
# <模块名>状态

- 模块职责：一句话说明稳定边界。
- 当前状态：当前已实现能力和未完成边界。
- 最近变更：最近一次有意义的行为变化，不写流水账。
- 当前接口：关键入口、数据流或对外约束。
- 已知问题：当前仍成立且可行动的问题；没有则写“无已知阻塞”。
- 下一步：最接近当前状态的 1-3 项，不写愿望清单。
- 验证证据：YYYY-MM-DD；本模块的命令或探针、结果和限制。全量统计链接到项目总状态，不复制数字。
- 相关决策：可选，只链接直接相关 ADR。
- 最后更新：YYYY-MM-DD
```

## ADR 准入与模板

仅当决策影响长期架构、安全边界、数据归属、核心协议或跨模块协作，并且代价较高或未来可能再次被质疑时，才新增 ADR。局部重构、普通库选择和可由源码重建的事实不写 ADR。

```markdown
# ADR-NNN：标题

- 状态：proposed | accepted | superseded
- 记录日期：YYYY-MM-DD
- 影响范围：模块或边界

## 背景

## 决策

## 选择理由与未采用方案

## 后果

## 关联状态文档
```
