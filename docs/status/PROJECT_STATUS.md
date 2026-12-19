# 项目总状态

- 当前阶段：Milestone 2 · P0 Windows 桌面编程工作台。
- 最后更新：2026-12-20

## 跨模块当前快照

应用版本号不能单独用来判断内核和功能。公开安装包以对应发布标签的清单和更新说明为准。

公开仓库为 [栖舟（xizhou）](https://github.com/xxxxxxxxxxxxxxxxxxx20gex/xizhou)。旧客户端仍使用改名前的更新地址，需保留旧路径的重定向，见[更新验证](testing-release-status.md#最近发布)。

| 范围 | 应用 / Core | 核对依据 |
| --- | --- | --- |
| 源码基线 | 0.4.0 / 0.177.4 | [应用版本](../../package.json)、[暂存清单](../../bundled/runtime-manifest.json)与 [Debug 验证](testing-release-status.md#当前验证基线)。未发布功能包括[多模型渠道](model-config-status.md)、[分步更新与可选自动下载](ui-shell-status.md#窗口与设置)、[普通对话目录设置、智能命名](workspace-thread-status.md#目录与历史)、[侧聊独立换模](workspace-thread-status.md#排队引导与临时侧聊)、[桌宠双狗联动精灵图、批量导入与动作关联](../../src/features/desktopPet/README.md#使用与配置)和[文档质量治理技能](agent-capabilities-status.md#技能来源与能力边界)。 |
| 最近发布 | v0.4.0 / 0.177.4 | [更新说明与升级前备份](../releases/v0.4.0.md)和[发布资产验证](testing-release-status.md#最近发布)。 |

- **执行与配置**：React / Tauri 通过 stdio JSON-RPC 连接唯一执行核心 `codex app-server`。主窗[收起到后台与重复启动](ui-shell-status.md#窗口与设置)保留原进程，主动退出和更新安装共用[核心清理](runtime-status.md)。所有会话共用一个[激活渠道](model-config-status.md)，换渠道时重启内核；同一已配置的混合渠道在回合间切换模型不重启，只有需要转换的渠道才启动[兼容组件](../decisions/ADR-006-optional-model-bridge.md)；[会话权限](approvals-status.md)以 Core 回执为准，切换模型不重置权限。
- **会话与文件**：[项目与线程](workspace-thread-status.md)负责恢复、分叉、排队、临时只读侧聊和文件预览；[时间线](timeline-status.md)呈现消息、工具过程、审批和[文件变更摘要](diff-status.md)。
- **数据与扩展**：[运行目录](runtime-status.md)与官方 Codex 隔离，支持仅切换或校验复制后切换，迁移后可单独确认清理重复历史和粘贴图片；渠道密钥只存于 Windows Credential Manager；[可选凭证技能](credentials-status.md)另用明文文件。[技能与 MCP](agent-capabilities-status.md)由工作台管理，[内置 UI 插件](../plugin-development.md)可独立开发、随应用编译接入，不接入 Core 插件市场。栖舟提供[插件对话连接与独立选模](../plugin-development.md#插件对话)，支持编辑页在切换会话时保留现场，业务工具由插件定义。

## 项目级风险

- [多协议验证](testing-release-status.md#多协议验证)区分本机模拟和真实服务。切换模型可能将原历史交给另一上游，工具、图片与长上下文能力不保证等价；正式包需复核 10 MiB 压缩增量预算。
- Core 可能后台迁移旧会话。升级前备份完整 `CODEX_HOME`，降级不保证能读取已迁移数据。隔离探针不能代表大型旧库、忙文件或损坏数据，见 [ADR-005](../decisions/ADR-005-native-history-migration.md)。
- [客户端](app-server-client-status.md)隔离旧进程事件，但不会自动恢复崩溃时的任务。渠道配置和系统凭据跨存储写入只有失败补偿，不能保证崩溃原子性。
- 文件大小未知或检查后变大时，预览仍可能完整传输；超长活动、大型变更及完整 WebView2 操作仍需验证。浏览器专项不等于真实桌面验收。
- Runtime 二进制不进入 Git。打包会重新暂存，`release:verify` 不比对 Git 提交；上传前须按[发布步骤](../../README.md#发布-windows-安装包)核对候选提交的清单。目前没有 CI；Updater 验签不能替代 Windows Authenticode。

## 下一里程碑

1. 验收真实系统凭据、多渠道对话和第三方 MCP OAuth，维持个人 API Key 使用边界。
2. 完善断线后的会话恢复，明确进行中任务的失败、重试与状态回收。
3. 在干净 Windows 环境复核安装升级、沙箱和配套程序，建立 CI 与 Authenticode 签名基线。

## 完整验证基线

- 2026-12-20，`pnpm test:quality` 通过，100 个前端测试文件共 830 项、34 项高德离线、90 项 Rust（另 3 项按需运行）、Go test/vet 和四协议隔离探针，以及类型、静态分析和生产前端构建检查。
- [Debug 与协议验证](testing-release-status.md#当前验证基线)、[浏览器、桌面与技能离线专项](testing-release-status.md#专项覆盖与边界)独立执行。已发布内容以[发布记录](testing-release-status.md#最近发布)为准。
