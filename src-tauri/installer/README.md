# Windows 安装显示名与兼容身份

`installer.nsi` 来自 Tauri CLI 2.11.4 的官方模板（Apache-2.0／MIT）：
https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.11.4/crates/tauri-bundler/src/bundle/windows/nsis/installer.nsi

定制范围：`UNINSTKEY` 和 `MANUPRODUCTKEY` 固定为旧安装注册键；默认安装目录及目录选择器后缀使用 `MAINBINARYNAME`（xizhou），不使用中文显示名。显示名称、EXE 元数据、安装器、卸载列表和新快捷方式使用配置中的“栖舟”。应用 identifier 保持不变，保留任务栏分组和数据访问身份。旧安装目录按官方恢复流程复用，新安装默认位于 `%LOCALAPPDATA%\xizhou`，用户仍可自选路径。

普通安装的开始菜单和桌面创建函数复用 `CreateMissingBrandShortcut`，只创建缺失链接；原模板已识别的本应用旧目标仍按原流程更新。`MigrateBrandShortcut` 在安装后仅迁移当前安装的 codex-shell.lnk，并检查新名称是否冲突。Windows 已固定的任务栏项目不修改，必要时取消旧固定后重新固定。

升级 Tauri CLI 时必须对比官方模板并重新验证注册键、默认目录差异和安装器生成；不要手工修改生成于 target 的脚本，也不要将完整模板当作自研安装器扩展。
