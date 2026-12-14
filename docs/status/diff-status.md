# Diff 与文件变更状态

- 模块职责：在时间线中汇总本轮文件变更，提供文件打开与定位入口。
- 当前状态：展示文件数、路径、变更类型和增删行数，不展示逐行补丁。未删除的路径可打开当前文件或在资源管理器中定位；这不是历史文件快照。
- 最近变更：文件变更集中在时间线，右侧提供[项目文件预览](workspace-thread-status.md)，不再重复渲染变更面板。
- 当前接口：[TurnFileChanges](../../src/features/threads/TurnFileChanges.tsx) 遍历 `fileChange.changes`，由 [parseUnifiedDiff](../../src/features/diff/unifiedDiff.ts) 统计各项增删。同一路径累加次数并取最后一次变更类型，不能当作最终工作树的净差异。[会话状态](../../src/features/runtime/sessionState.ts) 另行接收和重建 `diffsByTurnId`，不是该摘要的数据源。
- 已知问题：缺少超大补丁的解析预算与二进制专用提示。
- 下一步：验证大型变更统计的耗时、内存与二进制文件展示边界。
- 验证证据：2026-12-14，[质量基线](testing-release-status.md#当前验证基线)中的解析、会话状态和组件用例覆盖增删计数、历史重建、文件打开／定位回调与错误提示；不代表真实桌面定位验收。
- 最后更新：2026-12-14
