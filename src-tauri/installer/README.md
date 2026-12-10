# Windows 安装显示名与兼容身份

`installer.nsi` 来自 Tauri CLI 2.11.4 的官方模板（Apache-2.0／MIT）：
https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.11.4/crates/tauri-bundler/src/bundle/windows/nsis/installer.nsi

定制范围：`UNINSTKEY` 和 `MANUPRODUCTKEY` 固定为旧安装注册键；默认安装目录及目录选择器后缀使用 `MAINBINARYNAME`（xizhou），不使用中文显示名。显示名称、EXE 元数据、安装器、卸载列表和新快捷方式使用配置中的“栖舟”。应用 identifier 保持不变，保留任务栏分组和数据访问身份。旧安装目录按官方恢复流程复用，新安装默认位于 `%LOCALAPPDATA%\xizhou`，用户仍可自选路径。

`brand-migration.nsh` 在安装后迁移桌面和开始菜单中的旧快捷方式，仅处理目标指向当前安装目录中 xizhou.exe／codex-shell.exe 的链接，覆盖普通安装与 updater 模式。其他应用同名链接不改动。Windows 已固定任务栏项目受系统缓存管理，旧固定项必要时需取消固定再从新快捷方式固定，不承诺安装器能刷新全部旧固定项。

升级 Tauri CLI 时必须对比官方模板并重新验证注册键、默认目录差异和安装器生成；不要手工修改生成于 target 的脚本，也不要将完整模板当作自研安装器扩展。
