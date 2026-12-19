# 凭据安全状态

- 模块职责：在 Windows Credential Manager 保存渠道 API Key，仅在后端读取并注入授权子进程。
- 当前状态：服务 com.codexshell.desktop、账号 provider-channel-credentials 保存按渠道 ID 索引的映射。前端只能提交密钥和查询存在性，无回读接口；MCP Token 继续使用栖舟独立的环境变量注入。
- 最近变更：连接测试与智能命名仅在渠道 ID 和已保存地址一致时复用密钥（忽略首尾空白与地址末尾的 `/`）。启动时在同一配置锁内读取渠道和密钥。保存时如改址或复用旧 ID，不能沿用旧密钥。
- 迁移边界：v1 使用稳定的 vendor-legacy ID，保留 settings.v1.bak.json；新映射及配置成功写入后才删除旧凭据。备份或落盘失败上报且保留旧凭据，重试不会生成另一个随机身份。首次启动也先持久化默认渠道身份。
- 当前接口：save_model_settings(settings, expected, secretChange)、channel_secret_presence、[active_channel_with_key、key_for_destination（后端）](../../src-tauri/src/config/channel_keys.rs)、migrate_legacy_channel_secret、save_mcp_secret、read_environment。
- MCP 保存边界：与渠道配置事务不同，MCP 依次写 Core 配置、写／删系统凭据、重载；重载失败不跳过凭据处理，配置被上层覆盖作为警告返回。凭据失败时配置可能已落盘，界面明确报告并提供重新编辑或删除重试，不能保证跨存储原子性。远程地址在新增／编辑及启用写入边界要求 HTTPS，HTTP 只允许本机回环。
- 可选[凭证技能](../../bundled/skills/local-credential-memory/SKILL.md)：安装时请求默认关闭，以 Core 回执为准。[本地明文文件](../../README.md#技能)独立于系统凭据库。查询只检查记录，不联网；读取或临时使用不代表同意保存。按服务、环境、账号及连接地址辨别同名记录，来源冲突时不自动合并或覆盖。删除本地条目不等于服务端撤销。以上是技能指令，不是新的后端权限控制。安装包不含凭证数据，不提供渠道密钥导出，不自动读取官方 Codex 的存储。
- 渠道安全边界：Key 不进入源码、普通配置、日志、命令行参数或前端回读。连接探针返回状态与数量，不返回密钥或响应正文。
- 保存时先检查配置及预期版本，持有凭据锁完成密钥更新和配置提交；配置失败恢复旧映射，回滚失败显式报错。配置通过同目录临时文件原子替换。
- 已知问题：文件系统与系统凭据不支持跨存储崩溃原子提交；进程被强制结束、断电或补偿写入失败时可能需要重新保存渠道密钥。v1 最后删除旧凭据失败时新配置已有效，旧条目可能残留，不能假定自动清理成功。单条映射受 Windows 凭据容量限制。未在真实 Credential Manager 执行本次增删与故障注入验收。
- 下一步：人工验证真实系统凭据增删、迁移及容量边界；不为测试改动现有用户密钥。
- 验证证据：2026-12-19，Rust 单测覆盖地址、端口、路径、末尾斜杠、变更密钥及复用旧 ID 的校验。2026-09-10，Rust 测试使用内存写入替身覆盖配置失败补偿、补偿失败报错、密钥失败不提交配置；临时目录测试覆盖初始身份持久化、原子替换、迁移失败和稳定 ID。上述不等于真实 Keyring 测试，完整基线见 [测试与发布](testing-release-status.md)。
- 相关决策：[ADR-002](../decisions/ADR-002-isolated-runtime-data.md)、[ADR-004](../decisions/ADR-004-model-provider-channels.md)。
- 最后更新：2026-12-19
