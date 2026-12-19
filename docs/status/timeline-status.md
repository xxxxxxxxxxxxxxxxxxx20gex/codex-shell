# 任务时间线状态

- 模块职责：将主会话和侧聊的消息、计划、工具、命令与错误组织为多轮时间线。
- 当前状态：[ConversationTimeline](../../src/features/threads/ConversationTimeline.tsx) 在单一滚动容器中渲染保留的回合（最多 200 轮）。可见起点用于定位导航，不是虚拟列表。
- 最近变更：复用未变化的历史回合。流式正文只合并连续追加的 Markdown 刷新，首段、替换、审核提示和结束状态立即显示，不改变事件处理顺序。
- 当前接口：`agentSessionReducer`、`ConversationTimeline`、`ConversationTurn`、`TurnActivityGroup`、`TurnActivityItem`、`MarkdownContent`、`TurnFileChanges`、`TurnPlanView`。
- 最后更新：2026-12-19

## 输入确认与历史编辑

- 主会话和侧聊共用[回合合并逻辑](../../src/features/runtime/turnReconciliation.ts)。新输入以 `clientUserMessageId` 对应 Core `userMessage.clientId`，不按文本去重。首条确认原位替换，避免排到先到的工具活动之后；旧历史可没有 ID。
- 引导在等待连接或 `turn/steer` 时即显示“等待处理”，按实际接收顺序确认。其他用户事件不清除占位；回合结束仍未确认时标为“尚未确认接收”。失败只移除该本地占位，保留重试入口，重新加载以 Core 历史为准。排队撤回见[项目与线程](workspace-thread-status.md#排队引导与临时侧聊)。
- 末回合结束且只有一条用户输入时可替换该轮。`thread/revert` 用返回的元数据和游标刷新历史，与 `thread/reverted` 合并处理。切换、重置或新回合使旧响应失效。回退失败保留编辑草稿；回退已成功但刷新失败则清除旧编辑目标，保留草稿，防止二次回退。回退不撤销文件修改。
- `AsyncQuestionCard` 允许选项或自由输入，提交时锁定，失败保留答案。经 send／steer 发送 `send_user_message_question_reply`，`questionItemId` 包含工具名、消息 ID 和问题索引。只用已确认的历史消息按 ID 恢复已答状态，不从乐观占位或旧纯文本推断。气泡展示答案而非协议封装。

## 回复、资源与布局

- 首个活动组全部为上下文压缩且紧接用户消息时，先展示用户消息，不依赖 `clientId` 判断。推理、工具和中途引导保持原顺序。
- 主会话和侧聊共用 [Core 展示判定](../../src/features/threads/agentMessagePresentation.ts)。`show` 允许正文；`hide`、`block` 或已标记但无展示指令时，界面显示替代文案。此规则收到结构化标记后才生效，不是流式预审。
- `normalizeFileCitations` 将合法的 `:codex-file-citation{path="绝对路径" purpose="output|source"}` 转为链接，不改历史、代码块、行内代码或既有链接。无效指令保留文字，非法协议不打开。图片语法显示文字链接，不让浏览器直接加载磁盘路径。
- 完成回合的本地图片、Markdown、PDF 和表格经 `fs/getMetadata` 核实后进入回复附件。按规范化路径跨回复和过程去重，不合并不同路径的原图与预览。时间线内同一路径只共享在途请求；本地缩略图靠近视口才读取，远离后释放预览，过程资源折叠为文件行。本地 Markdown 在文件面板查看，外部 URL 交给浏览器。另见[文件变更摘要](diff-status.md)。
- 主会话和侧聊的完整日期、分钟和操作同排，悬停时间可看秒数。有过程时只在过程区显示回合耗时，无过程时显示在回答下方。折叠摘要保留实际执行动作；没有动作和计时数据时显示“查看过程”。消息和表格复制均在原位反馈，失败可重试。
- 代码块默认横向滚动，换行不改变复制内容。表格铺满正文列，宽表在表内横滚，流式追加保留滚动位置。右上角固定按钮复制当前表头和全部行列为 TSV，单元格内换行和制表符转为空格，不含链接目标和外围正文。
- 主会话输入区底部叠放，`ResizeObserver` 测量完整高度并更新末尾占位，不压缩导航与滚动轨道。原本在底部时继续贴底，阅读旧消息时保持位置。侧聊独立布局，视觉规范见 [DESIGN.md](../../DESIGN.md)。

## 风险与验证

- 已知问题：MCP／动态工具结果以截断 JSON 显示；单个超长命令日志尚未虚拟化。
- 下一步：验证长活动性能、WebView2 剪贴板与真实模型下的编辑重发链路。
- 验证证据：2026-12-19，时间线测试覆盖增量合并、延迟增高与手动滚动、历史回调、附件释放、时间缺失、生成中、完成态、隐藏与阻止。2026-12-14，会话状态测试覆盖首条输入迟到确认、有无客户端 ID 的轮前压缩和引导顺序。消息操作、历史回退、问答与附件专项见[测试与发布](testing-release-status.md#专项覆盖与边界)。
