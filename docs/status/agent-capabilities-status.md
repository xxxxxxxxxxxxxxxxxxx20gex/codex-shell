# 智能体命令与扩展能力状态

- 模块职责：把 app-server 的 Skill、MCP、上下文压缩、目标、计划和 Review 映射为 Composer `+` 菜单与 `/` 快捷命令体验。
- 当前状态：工作台管理独立 Skill 和用户级 MCP 配置，不管理 Core 插件市场或安装生命周期。桌宠属于[内置 UI 插件](ui-shell-status.md#内置-ui-插件与桌宠)，与 Core 插件协议无关。
- 最近变更：项目文档管理的默认提示词聚焦导航、交接与变更同步，区别于[项目文档质量治理规范](../../bundled/skills/project-doc-audit/SKILL.md)的审查任务。凭证管理补充同名账号与来源冲突处理，保留栖舟独立存储约定。
- 当前接口：`ComposerAddMenu`、`ComposerIntentControl`、`SlashCommandMenu`、`SkillPicker`、`SkillManagementPage`、`McpStatusPanel`、`ReviewPanel`、`useAgentCommands` 及固定协议 RPC 包装。`/review` 和审查面板只在当前会话发起审查。
- 最后更新：2026-12-16

## 技能来源与能力边界

- [资源解析](../../src-tauri/src/builtin_skills.rs)依次检查资源目录下的 `_up_/bundled/skills` 和 `bundled/skills`，以目标技能存在 `SKILL.md` 为准。只有 Debug 可再回退到源码。安装不覆盖已有目录，依赖、重装与恢复见[技能说明](../../README.md#技能)。
- 安装、更新和卸载通过扩展 revision 刷新列表。随包技能新装后请求默认关闭；启停写入 `skills/config/write`，以 `effectiveEnabled` 为准。管理页另查内置别名，选择器仅列启用项，提交使用 Core 返回的名称与路径。
- `builtin_skill_updates` 仅在技能页检查当前数据目录下、列入随包清单的用户副本。新装和更新时在目录内记录 `.xizhou-builtin.sha256`，用相对路径和内容判定变化。没有基线且内容不同须确认；本地已修改或校验失败不提供覆盖。`update_builtin_skill` 暂存随包副本，核对数据目录和两侧指纹，备份后复核，再原位替换；失败尝试回移，恢复失败提示备份路径。断电可能中断两次移动，恢复见[技能说明](../../README.md#技能)。不修改官方系统技能或其他目录。
- [技能目录](../../src/features/commands/skillCatalog.ts)决定内置组的固定顺序；系统组 `cs-docs` 置前。其余按名称和路径排序，不随安装、启停或 Core 返回顺序改变。管理页、详情和 `/skills` 展示已安装副本的名称与说明，可按随包名称搜索旧副本；改名时更新按钮显示目标名称。项目与管理员技能不提供卸载。
- `cs-docs` 区分安装版与源码。`project-management-docs` 侧重导航与交接；`project-doc-audit` 侧重核实已有记录，未要求修改时只读。两者均为技能指令，不改变会话权限。`local-credential-memory` 的授权边界见[凭据安全](credentials-status.md)。
- 高德支持地点分页、路线消歧、途经点、避收费及真实底图行程图，不自动核实班次、价格或房态。
- [通用生图](../../bundled/skills/image-gen/SKILL.md)：命名渠道与默认配置独立，配置不完整不借用其他组或对话密钥。仅无新默认配置且未指定渠道时兼容旧环境变量及其型号路由。普通任务直接交付 PNG，视觉检查按需使用预览，失败不自动重发。支持范围见[调用指南](../../bundled/skills/image-gen/references/cli.md)。

## MCP 配置与运行状态

- 同名注册分环境展示，OAuth 与资源读取携带注册的 `environmentId`，用户配置只编辑用户层条目。
- 管理界面：用户配置与运行状态合并为单一列表，工具／资源按需展开；新增／编辑替换列表，表单独立滚动、底部保存／取消固定。删除需模态确认；其他配置来源仅展示状态，不提供用户层编辑开关。
- MCP 启动提示：启动失败按 Thread、环境和服务器名隔离为 8 秒警告，同一可见失败不延长计时。非失败状态刷新面板并清除对应警告；Runtime 停止清理启动警告。OAuth 结果仍提供反馈。
- 安全与生命周期：Token 通过系统凭据或环境变量引用，新增/替换 MCP Token 后需在任务结束后重启 Runtime；扩展变更刷新状态，不自动中断任务。凭据写入失败不撤销已写配置，须重新编辑补充 Token；删除凭据失败保留确认框供重试。资源预览累计至 100000 字符即停止拼接，但 RPC 仍先接收完整响应。非模态命令面板不限制焦点，删除确认使用原生模态 dialog。

## 风险与验证

- 已知问题：Images 编辑与多参考图未完成真实服务验收。高德账号权限、配额与干净机器上的外部依赖也未验收。
- 下一步：核验第三方 MCP OAuth 与系统凭据写入，验证干净 Windows 的随包技能安装。
- 验证证据：2026-12-16，Vitest 验证两项文档技能的安装、默认关闭、启停、卸载和固定顺序。隔离 Core 0.177.4 从 Debug 资源识别六个技能，分别用 `skills/config/write` 关闭、开启两项文档技能及凭证管理，强制刷新 `skills/list` 核对三者互不影响。未调用模型或修改用户技能。
- 2026-12-15，原有技能回归覆盖旧副本确认、更新拒绝后重查、修改保护、备份和失败回移；隔离 Core 验证原路径替换后启停状态保持。打包和界面验证见[测试与发布](testing-release-status.md#内核与技能)。
