# 智能体命令与扩展能力状态

- 模块职责：把 app-server 的 Skill、MCP、上下文压缩、目标、计划和 Review 映射为 Composer `+` 菜单与 `/` 快捷命令体验。
- 当前状态：工作台管理独立 Skill 和用户级 MCP 配置，不管理 Core 插件市场或安装生命周期。桌宠属于[内置 UI 插件](ui-shell-status.md#内置-ui-插件与桌宠)，与 Core 插件协议无关。
- 最近变更：2026-12-15，管理页与 `/skills` 共用名称、ID、摘要和描述搜索。管理页另查内置目录别名，选择器仅列启用项，提交仍使用 Core 返回的原始名称和路径。
- 当前接口：`ComposerAddMenu`、`ComposerIntentControl`、`SlashCommandMenu`、`SkillPicker`、`SkillManagementPage`、`McpStatusPanel`、`ReviewPanel`、`useAgentCommands` 及固定协议 RPC 包装。`/review` 和审查面板只在当前会话发起审查。
- 最后更新：2026-12-15

## 技能来源与能力边界

- [资源解析](../../src-tauri/src/builtin_skills.rs)依次检查资源目录下的 `_up_/bundled/skills` 和 `bundled/skills`，以目标技能存在 `SKILL.md` 为准。只有 Debug 可再回退到源码。安装不覆盖已有目录，依赖、重装与恢复见[技能说明](../../README.md#技能)。
- 进入页面、扩展 revision 变化和安装／卸载后刷新列表。安装后请求默认关闭；启停写入 `skills/config/write`，以 `effectiveEnabled` 为准。关闭失败或策略仍启用时提示。
- 内置组按兔子生图、高德、项目文档管理、凭证管理排列；系统组 `cs-docs` 置前，支持安装、启停和卸载。其余按名称和路径排序，不随安装、启停或 Core 返回顺序改变。可卸载项的按钮在开关左侧；项目与管理员技能仅标注来源，不提供卸载。
- `cs-docs` 区分安装版与源码，无仓库时按版本和界面排查。`project-management-docs` 沿用已有导航，区分只读审查和变更同步。`local-credential-memory` 的授权边界见[凭据安全](credentials-status.md)。
- 高德支持地点分页、路线消歧、途经点、避收费及真实底图行程图，不自动核实班次、价格或房态。
- 生图交付：image-gen 默认核对成功记录与输出文件后直接展示原图，不再强制回传成图进行视觉检查；按需通过本地 prepare_preview.py 生成长边最多 1024px 的 JPEG，保留原图、不覆盖目标。看图或续答失败后优先交付已有产物，不重复生图；此为工作流缓解，不代表网关断流已修复，亦不改变 Core 重试策略。
- 生图支持 Chat、Images generations 和 multipart edits，按脚本中的模型集合路由。仅登记 Images 文生图的型号携带参考图时拒绝调用。`--mask` 在读取配置、文件和发送请求前被拒绝。纯色背景可用本地脚本离线抠图，不代表渠道支持透明输出。具体支持范围见[生图 CLI](../../bundled/skills/image-gen/references/cli.md)。

## MCP 配置与运行状态

- 同名注册分环境展示，OAuth 与资源读取携带注册的 `environmentId`，用户配置只编辑用户层条目。
- 管理界面：用户配置与运行状态合并为单一列表，工具／资源按需展开；新增／编辑替换列表，表单独立滚动、底部保存／取消固定。删除需模态确认；其他配置来源仅展示状态，不提供用户层编辑开关。
- MCP 启动提示：启动失败按 Thread、环境和服务器名隔离为 8 秒警告，同一可见失败不延长计时。非失败状态刷新面板并清除对应警告；Runtime 停止清理启动警告。OAuth 结果仍提供反馈。
- 安全与生命周期：Token 通过系统凭据或环境变量引用，新增/替换 MCP Token 后需在任务结束后重启 Runtime；扩展变更刷新状态，不自动中断任务。凭据写入失败不撤销已写配置，须重新编辑补充 Token；删除凭据失败保留确认框供重试。资源预览累计至 100000 字符即停止拼接，但 RPC 仍先接收完整响应。非模态命令面板不限制焦点，删除确认使用原生模态 dialog。

## 风险与验证

- 已知问题：Images 编辑与多参考图未完成真实服务验收。高德账号权限、配额与干净机器上的外部依赖也未验收。
- 下一步：核验第三方 MCP OAuth 与系统凭据写入，验证干净 Windows 的随包技能安装。
- 验证证据：2026-12-15，`SkillManagementPage.test.tsx` 复现并验证中文搜索、禁用过滤及选择回传。隔离 Core 通过 `skills/list` 核对项目文档与凭证技能的中文名及默认提示，`skills/config/write` 分别启停后重读与回执一致。未调用模型或操作真实凭证。其他专项见[测试与发布](testing-release-status.md#专项覆盖与边界)。
- 2026-10-05，使用一张草图验证 `gpt-image-2.5 --image`，Chat 路径返回 1536×1024 PNG。该次结果不证明其他模型、路由或当前账号可用。
