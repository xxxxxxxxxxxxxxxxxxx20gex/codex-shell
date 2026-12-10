# 测试与发布状态

- 模块职责：维护质量门禁、Runtime 兼容验证、Windows 发布证据及未覆盖边界；模块行为由对应状态文档维护，历史由 Git 保留。
- 当前状态：发布版本为 v0.2.0，使用 Core 0.160.1 和既有 Updater minisign 公钥，包含 Soft Notebook、品牌／小狗动画、任务栏修复及文档／凭证 Skill。客户端检查更新后下载、验签并安装，不展示更新正文。Windows Authenticode 尚未配置，SmartScreen 仍可能提示未知发布者。
- 当前接口：`pnpm test:quality` 执行 TypeScript、ESLint、Vitest、高德离线测试、production build、Knip、Cargo check、Rust 单测、严格 Clippy 和 diff 检查。专项入口见 [测试脚本说明](../../tests/scripts/README.md)。
- 2026-12-10，历史层级及缩进修复：`pnpm test:quality` 通过（83 文件／553 项前端、34 项高德、52 项 Rust，1 项交互测试忽略）。项目列表、工作台与排序三个浏览器专项四尺寸通过；项目专项覆盖深浅主题、reduced-motion、文字实际位置（普通内容 12px、项目内容 36px）、完整选中行、hover／焦点、菜单 Escape／外部关闭、折叠及项目移除／重新添加。先前仅检查分组 DOM 的测试未发现通用按钮优先级覆盖缩进，本次新增几何断言。Debug 重建及 Runtime／companion 哈希通过；保留既有大 chunk／链接器提示，未做真实 WebView2 人工验收或生产发布。
- 已知问题：缺少 CI、Windows Authenticode、超长活动虚拟化和三栏拖拽端到端覆盖。Vite 主 chunk 超过 500 kB；Rust 既有格式差异尚未整理，`cargo fmt --check` 未纳入门禁。生图 `--mask` 未接通上传，不得据参数存在宣称遮罩编辑可用。
- 下一步：真实系统凭据、多渠道对话、第三方 MCP OAuth、干净 Windows 安装升级、大型历史迁移，以及生图编辑／遮罩契约补齐后的专项验证。
- 最后更新：2026-12-10

## 当前验证基线

- 2026-12-10，Debug 输出改名：`pnpm desktop:build` 通过，专用配置生成 `xizhou.exe`，Runtime 与 companion 哈希通过。实际启动进程路径为新文件名，窗口标题为“栖舟”，原生图标检查通过；TypeScript、Cargo check、52 项 Rust 测试（1 项忽略）及 Clippy 通过。构建同时包含 production frontend build。该配置仅由 Debug 打包脚本加载；`tauri dev`、`cargo run` 和正式发布沿用原有命名，用户数据与仓库目录未迁移。未验证生产安装升级。

- 2026-12-10，Debug 改名后复审重新运行 `pnpm test:quality` 通过（83 文件／558 项前端、34 项高德离线、52 项 Rust，1 项忽略），包含类型、ESLint、production build、Knip、Cargo check 和 Clippy。受影响文档的相对文件链接及构建脚本语法检查通过。既有存储回归覆盖读取损坏记录后移动与移除仍保留已加载的成员、顺序和原存储；本轮仅更新文档，未重复桌面启动或安装升级验收。
- 2026-12-10，本次项目列表专项在四尺寸浅深主题通过，覆盖项目整体优先于置顶和普通对话、拖到已展开标题下半区后实际向下换位。此前专项：项目列表、会话排序与工作台四尺寸浏览器验证通过，覆盖真实拖拽、取消、键盘及刷新保序；未做真实 WebView2 人工验收。

- 2026-12-10，GPT-6／6.1 快捷 ID 恢复：18 项模型定向测试、552 项全量前端、34 项高德离线、TypeScript、ESLint、production build 通过。首轮 Knip 发现上一轮小狗探针的浏览器绝对导入被当成本地缺失文件，改为基于 location.origin 的 URL 后 Knip 与 Rust check／单测／Clippy 通过；小狗探针四尺寸回归通过。Debug 构建与 Runtime／companion 哈希通过。未测试收费模型或实际网关支持。

- 2026-12-10，双犬填色清理：完整质量门禁通过（551 项前端、34 项高德离线、52 项 Rust，1 项忽略）；新增线稿／眼睛／项圈路径 SHA-256 不变断言，浏览器 8 个像素点确认去除遮线补色并恢复头顶间隙透明，四尺寸深浅主题交互回归通过。首轮测试引用 Node crypto 导致 TypeScript 门禁和构建失败，改为 Web Crypto 后重跑通过。Debug 重建及 Runtime／companion 哈希通过，未做真实 WebView2 人工验收或生产发布。

- 2026-12-10，双犬反馈修复：完整质量门禁通过（550 项前端、34 项高德离线、52 项 Rust，1 项忽略）。小狗和工作台四尺寸深浅主题专项通过；新增实际变换矩阵断言，覆盖扩展感应区域、普通模式点击位移、reduced-motion 即时姿态，组件测试覆盖连续点击重播与唯一计时器。此前测试只证明动画名称／状态存在，不能证明反馈清晰可见；Debug 重建与 Runtime／companion 哈希验证通过，未做真实 WebView2 人工交互验收或生产发布。

- 2026-12-10，确认版手绘双犬：`pnpm test:quality` 通过（83 文件／549 项前端、34 项高德离线、52 项 Rust，1 项忽略），包含 TypeScript、ESLint、production build、Knip、Cargo check 与严格 Clippy。小狗 5 项测试覆盖路径结构、问候互斥／重复／超时、Escape、触摸／指针取消、页面隐藏／恢复和资源释放；小狗及完整工作台浏览器专项四尺寸深浅主题通过。保留已确认矢量造型，不是独立头耳关节动画。`pnpm desktop:build` 与 Runtime／companion 哈希校验通过，保留既有 Vite 大 chunk 和链接器提示；未发布生产包，未做真实 WebView2 人工交互或长期动画性能验收。

- 2026-12-10，历史菜单精简：删除上移／下移／重置菜单、专用图标及无调用的 reset／customized 接口；不清除既有排序，保留拖拽和 Alt+方向键。组件测试断言三项不再出现，四尺寸浏览器验证使用真实拖拽调整和恢复顺序、分页边界、焦点与菜单关闭。当前工作区完整质量门禁通过；包含并行小狗改动，非单独提交隔离基线。未做真实 WebView2 人工验收。

- 2026-12-10，项目选择器紧凑布局：四尺寸浅深主题验证空选择宽度、长项目名截断、取消按钮、悬浮几何稳定及键盘焦点通过；既有输入区菜单／reduced-motion 检查通过。`pnpm test:quality` 和独立临时目录 Debug 构建通过，未覆盖正在运行的程序。本次验证工作区仍包含并行的小狗改动，未将其纳入本次提交；未做真实 WebView2 人工验收。

- 2026-12-10，首页项目收录修复：新增 5 项控制器／组件回归覆盖选中立即登记、已移除项目恢复、新会话立即显示、后台更新不恢复、取消选择、保存失败和未知数据目录边界。工作台、历史排序与项目列表浏览器专项四尺寸通过，工作台与项目列表覆盖浅深主题。本次工作区完整质量门禁通过（83 文件／547 项前端、34 项高德离线、52 项 Rust，1 项忽略）；该总数包含同时存在的小狗界面开发改动，不作为本次单独提交的隔离基线。通过独立临时 target 完成 Debug 构建和 Runtime／companion 哈希验证，没有停止或覆盖正在运行的 Debug／Core；该构建同样包含工作区小狗改动。未验收真实 WebView2 的目录选择流程。

- 2026-12-10，历史图标居中修复：新增浏览器几何断言在修改前复现水平偏移、修改后四尺寸浅深主题通过，覆盖置顶／归档、项目移除、焦点及原有菜单／折叠／布局行为。项目列表四尺寸回归通过。`pnpm test:quality` 通过（539 项前端、34 项高德离线、52 项 Rust，1 项忽略）；CSS 仅隔离普通按钮和紧凑图标按钮的样式。新增悬浮检查后使用条件等待动画结束，避免过渡期间误判隐藏状态。Debug 重建及 Runtime／companion 哈希通过；未做真实 WebView2 人工验收。

- 2026-12-10，项目移除／添加：`pnpm test:quality` 通过（82 文件／539 项前端、34 项高德离线、52 项 Rust，1 项忽略），包含 TypeScript、ESLint、production build、Knip、Cargo check 和严格 Clippy。回归覆盖旧隐藏记录迁移、移除／刷新／显式重新添加、空项目保留、置顶与运行会话过滤、数据目录隔离、选择器取消／失败／双击／迟到响应、存储损坏／写入失败／上限。工作台、历史排序和项目列表三个浏览器专项四尺寸通过；项目列表覆盖深浅主题、reduced-motion、键盘操作、焦点和 28px 按钮。首轮 ESLint 生命周期引用、Knip 测试入口和工作台旧选择器问题均修正并复跑通过。Debug 构建及 Runtime／companion 哈希通过；未发布生产包，未进行真实 WebView2 文件夹选择或用户历史操作验收。

- 2026-12-10，跨项目排序修复：新增 Hook 回归在修复前失败、修复后通过，覆盖项目穿插、新会话、分页、组内移动和刷新保序。`pnpm test:quality` 通过（81 文件／530 项前端、34 项高德离线、52 项 Rust，1 项忽略）；Debug 构建与 Runtime／companion 哈希通过。历史排序浏览器专项四尺寸通过；首次误连脚本固定端口而超时，增加可选端口参数后复跑通过，不记为产品断言失败。删除指向缺失文件的扩展测试命令，技能／MCP 保留各自专项。未执行真实 WebView2 人工排序或生产发布。

- 2026-12-10，历史项目移除箭头并切换开／合文件夹图标后，`pnpm test:quality` 通过（529 项前端、34 项高德离线、52 项 Rust，1 项忽略）。工作台四尺寸、浅深主题探针验证两种图标互斥显示，点击／Enter／空格切换、隐藏会话跳过 Tab、Escape 不误展开、菜单／焦点和行布局通过；浏览器使用真实组件与模拟数据，未做真实 WebView2 人工验收。

- 2026-12-10，应反馈将纸船轮廓修整为有折面船帆、上扬船首、细船沿和错位水纹的 sailboat 标记，重新生成 Tauri 平台图标。`pnpm test:quality` 通过，81 文件／529 项前端、34 项高德离线、52 项 Rust（1 项忽略）；标题栏回归包含 5 项，确保五段矢量轮廓、雾蓝色、产品名称和技术安装标识。四尺寸深浅主题临时浏览器检查通过。Debug 已重建并比对 Runtime／companion，完整 native window/ICO 检查沿用上文 2026-12-10 原生流程；本轮未生成安装器或生产发布。

- 2026-12-10，栖舟品牌更新后 `pnpm test:quality` 通过：81 文件／529 项前端、34 项高德离线、52 项 Rust（1 项交互测试忽略），以及 TypeScript、ESLint、Knip、production build、Cargo check、严格 Clippy 和 diff 门禁。标题栏 5 项测试约束纸舟母版、新名称、共用 ICO 和旧安装身份；临时真实前端探针在四尺寸深浅主题验证 SVG 解码、18px 显示、焦点和无溢出，`check-studio-workspace.mjs` 同尺寸通过模式、草稿、导航及设置关闭焦点。`cs-docs` 格式校验及两个 Debug 资源文件哈希通过；未覆盖已安装用户副本。`pnpm desktop:build` 与 Runtime／companion 哈希通过；真实窗口标题为「栖舟」，Windows PowerShell 原生探针确认 ICON_BIG、EXE 与新 ICO 像素一致。保留既有 Vite 大 chunk／链接器提示；未重新生成安装器、截取 Explorer 任务栏或发布生产包。下方旧 C/S 图标的安装器／截图证据不代表本次纸舟验收。

- 2026-12-10，历史行图标缩小后 `pnpm test:quality` 通过（529 项前端、34 项高德离线、52 项 Rust，1 项忽略）。工作台四尺寸浏览器专项确认图标 14×14px、点击区域仍为 28px，悬停不改变行高，焦点／折叠／菜单检查通过，并保存操作按钮局部截图；未做真实 WebView2 人工回归。

- 2026-12-10，历史项目分组、紧凑样式和原生折叠更新后 `pnpm test:quality` 通过：81 个文件／529 项前端、34 项高德离线、52 项 Rust 测试通过，1 项交互测试忽略；TypeScript、ESLint、Knip、production build、Cargo check、严格 Clippy 和 diff 检查通过。工作台、历史排序两个浏览器专项覆盖四尺寸、浅深主题、项目标题／会话对齐、32px 行高、状态提示、菜单焦点与关闭、组内排序和跨项目拖放拒绝；折叠验证覆盖点击、Enter／空格、隐藏子项跳过 Tab、焦点及 Escape 不误展开，组件回归覆盖列表更新保留状态和切换数据目录重置。Debug 构建与 Runtime／companion 哈希通过；未发布生产包，未做真实 WebView2 人工回归。

- 2026-12-10，使用关闭 updater artifacts 的临时配置执行 `tauri bundle --debug --bundles nsis --no-sign` 成功，生成本地 Debug 安装器；提取最终 EXE 图标确认雾蓝图形，生成的 NSIS 脚本中安装器与卸载程序均引用同一源 ICO。未执行安装／卸载，未签名、上传或替换线上 v0.2.0 资产。

- 2026-12-10，原生图标检查发现增量构建的 EXE 仍嵌入旧图标；窗口／EXE 一致不足以证明使用新资源，已增加源 ICO 对照和 `build.rs` 的 `icons` 目录依赖。修复后 `pnpm desktop:build` 与 Runtime／companion 哈希通过；Windows PowerShell 5／7 原生检查通过，窗口 ICON_BIG、EXE 与源 ICO 像素一致。另通过 UI Automation 定位 Explorer 任务栏按钮并截取屏幕，确认当前 Debug 显示雾蓝图标；不将图标句柄检查等同于 Explorer 屏幕验收。未生成生产包，未验证已固定的旧快捷方式缓存。保留既有 Vite 大 chunk 与 Debug 链接器信息提示。

- 2026-12-10，OpenAI 推荐目录与雾蓝品牌图标更新、NSIS 安装器／卸载程序图标配置补齐后 `pnpm test:quality` 通过：80 个文件／523 项前端、34 项高德离线、52 项 Rust 测试通过，1 项交互测试忽略；TypeScript、ESLint、Knip、production build、Cargo check、严格 Clippy 和 diff 检查通过。真实快捷模型组件使用临时浏览器夹具在四个规定尺寸、浅深主题验证新版列表、参数切换、文字下限、边界、键盘焦点、Escape、外部点击和 reduced-motion。标题栏同尺寸／主题检查 SVG 加载、实际雾蓝像素、18px 几何、键盘焦点和无溢出；生成的 PNG 及 ICO 各尺寸完整解码、颜色和透明圆角通过。新增测试约束应用、安装器与卸载程序共用 ICO。未连接收费模型，未验证第三方网关对新 ID 的支持。

- 2026-12-03，Debug 实际进程核对：从注册模式宿主启动 CS，随包 Core 子进程不继承注册模式标志；四尺寸深浅主题覆盖设置页进行中、失败及重试状态。未执行管理员授权或验收本机沙箱安装。

- 2026-12-03，Studio Notebook 源码版执行 `pnpm test:quality` 通过：80 个文件／519 项前端、34 项高德离线、52 项 Rust 测试通过，1 项交互测试忽略；TypeScript、ESLint、Knip、production build、Cargo check、严格 Clippy 和 diff 检查通过。`pnpm desktop:build` 通过，Debug Runtime 与 companion 哈希通过；未生成新生产包，线上仍为 v0.2.0。保留 Vite 大 chunk 与 Debug 链接器信息提示。
- 2026-11-02，`pnpm desktop:build` 与 `pnpm release:package` 通过；Debug／Release 文件版本均为 0.2.0。Runtime 兼容门禁、安装器 minisign 签名、可信注释、manifest 及 Core／三个 helper 哈希通过；47 个 Release Skill 资源与源码一致。保留既有 Vite 大 chunk 与 Rust 链接器信息提示。
- 2026-10-23，复核全部 39 份跟踪 Markdown 的职责与引用；本地链接、标题锚点、文档中的 pnpm 命令名称，以及发布分支与 tag 的提交一致性分别检查。有效入口不等于已运行专项；已知失效的 extension 探针单独保留为问题。
- 以下为当前实现仍有效的最近专项证据，各行日期独立，不意味着本次文档整理重新执行了全部浏览器、Runtime 或在线服务验收。旧版本和被替代的验证流水由 Git 保留。

- 2026-12-03，`tests/scripts/check-studio-workspace.mjs` 在完整前端验证三种任务模式、键盘切换、跨视图草稿与模式保留、外观选择和关闭设置后的焦点；`check-soft-notebook-layout.mjs` 验证菜单、弹窗、对比度、系统主题及小狗动画。两项均覆盖四个规定尺寸、浅深主题。设置五类及高级模型弹窗已重新验证；渠道专项在四种尺寸均覆盖浅深主题和高级弹窗 Tab 焦点循环。工作台、Composer 和异步问答专项亦有通过记录；未发送远程任务。
- 2026-11-02，Soft Notebook、工作台、渠道、MCP、Composer、草图及异步问答专项四尺寸通过；均使用真实前端组件和模拟回调，不代表真实外部服务或完整 WebView2 安装升级验收。

## 专项覆盖与边界

| 范围 | 最近证据 | 已验证与限制 |
| --- | --- | --- |
| PDF 内部预览 | 2026-11-05，`test:pdf-preview` 与真实 Debug WebView2 | 指定两页 PDF 在四尺寸浏览器中像素非空、翻页／键盘、损坏输入和卸载通过；打包后在真实 WebView2 从原会话链接打开同一 PDF，两页内容与翻页正常，无 CSP／Worker／渲染错误。未覆盖所有 PDF 编码、加密文件输入或交互表单。 |
| 文件引用 | 2026-11-05，`test:file-citation-layout` | 四尺寸深浅主题通过正文链接、回复附件、键盘激活与溢出检查；29 项定向测试覆盖指令解析、特殊路径、代码保护、非法地址与资源去重。模拟打开回调，未验证系统 PDF 阅读器。 |
| 侧聊长回复布局 | 2026-11-11，`test:side-chat-layout` | 原实现因可选错误提示缺席而错排行，新增长回复测试在修复前失败；修复后四尺寸深浅主题通过消息区内部滚动、错误显隐、输入框边界、关闭按钮命中与实际关闭。使用真实组件／模拟 IPC，不宣称完整 WebView2 验收。 |
| 侧聊跨会话保留 | 2026-11-03，`test:side-chat-layout`、`runtime:probe-upgrade` | 真实 Hook／面板的四尺寸深浅主题检查切回消息／草稿、后台回复、返回重开、独立关闭和重置、字号／图标／焦点；Core 隔离探针确认父 Thread 退订后两个临时侧聊仍可续聊、上下文独立。定向测试覆盖迟到响应、容量边界、新对话归属迁移和删除清理；浏览器为模拟 IPC，不覆盖完整 App／WebView2 或收费模型。 |
| Windows 任务栏图标 | 2026-10-23，`check-window-icon.ps1` | 旧 Debug 复现缺少 `ICON_BIG`；修复后真实窗口小图标存在，大图标按实际 DPI 尺寸与 EXE 资源逐像素一致。Windows PowerShell 5／7 通过，150% DPI 为 48×48，真实任务栏截图正确；未验证固定快捷方式缓存或干净安装。 |
| 主题与共用界面 | 2026-10-23，`test:soft-notebook-layout` | 四尺寸技能、详情、斜杠菜单、个性化／外观／运行环境／诊断、空状态和 Portal；深浅对比度、系统实时切换、焦点、Escape／外部点击、文字下限通过。使用真实子组件与模拟数据，不挂载完整 App 或 Runtime；模型渠道由专用探针覆盖。 |
| 小狗 SVG | 2026-12-10，`test:workspace-dogs` 与工作台浏览器检查 | 保留确认版手绘轮廓；四尺寸深浅主题、局部倾身、点击／键盘问候、Escape、超时与固定区域通过；reduced-motion 下停止循环／过渡，保留即时倾身与静态问候反馈。未验收真实 WebView2 长期性能。 |
| 工作台与侧栏 | 2026-10-23，`test:workbench-layout` 与定向配色检查 | 四尺寸标题 hover、截断、列边缘、菜单焦点／关闭；新建对话浅色、深色及系统暗色的静止／hover 计算颜色、尺寸和键盘焦点通过。工作台探针为真实子组件加布局夹具；其 reduced-motion 覆盖为截图，不代表所有菜单交互都完整。 |
| Composer 与导航 | 2026-10-23 Composer；2026-10-20 timeline 联合探针 | 四尺寸拖拽增高、范围、键盘与 Escape、提示、队列、输入边界和 reduced-motion；联合探针扣除左右栏宽度，320px 输入下导航可点击、滚动轨道固定、最新回复避让且历史阅读锚点保留。未覆盖完整 WebView2。 |
| 提问、代码与资源 | 2026-10-23 提问／代码探针；2026-10-20 附件／链接 | 四尺寸深浅主题、自由输入、只读／锁定、焦点、代码长行／换行／复制、蓝色链接及附件布局通过；问答 ID 关联、历史确认和乐观输入排除有单测。文件／剪贴板回调为模拟，未验收 Excel 粘贴或完整桌面文件打开。 |
| 渠道与 MCP | 2026-10-23 四尺寸专用探针 | 列表／编辑／删除、输入、焦点、模态边界通过；配置冲突、凭据失败、重载失败、卸载保留、迟到响应和模型参数校准有回归。未写真实系统凭据或连接真实第三方 MCP 服务。 |
| 草图与终端 | 2026-10-23 草图；2026-10-08 终端探针 | 四尺寸及既有草图 150% DPI、曲线、单击、擦除、撤销／重做和画布比例检查；终端折叠、键盘、字号与边界通过。未验收真实 WebView2 手写触控。 |
| 历史排序与 Steer | 2026-10-20 排序；2026-10-14 Steer | 排序的持久化、分组、存储失败／上限、指针／键盘、取消和边缘滚动有单测与四尺寸证据；真实 Core＋本机模拟网关确认 steer 客户端 ID 经事件与历史回传。未使用收费模型。 |
| Runtime 与历史迁移 | 2026-10-07 兼容门禁；2026-10-12 问答／连续侧聊探针 | Core 0.160.1 的 875 个生成文件和当时 101 处调用／订阅门禁通过；原生设置／队列、Goal、分页、回退替换、普通／临时分叉、冷恢复及 legacy CLI／后台迁移通过。使用隔离 CODEX_HOME 与本机模拟 Responses 网关；未验证真实大型旧库或任意旧安装包直接升级。 |
| 内置 Skill | 2026-11-02 文档／凭证 Skill；2026-10-05 生图预览 | 两份 Skill 格式、三份源参考、7 个 Debug 资源哈希、7 项组件测试及 Edge 四尺寸技能界面（含详情失败提示）通过；本次 TypeScript、ESLint、490 项前端测试、Knip、Cargo check、52 项 Rust 测试（1 项忽略）、严格 Clippy、production build 和 Debug 构建通过，未执行真实凭证存取；生图预览 14 项 Python 测试覆盖缩放、透明背景、EXIF、防覆盖和非法输入。生图 Images 编辑路由及 `--mask` 未上传的问题于 2026-10-23 静态确认；不视为真实编辑验收。 |

## 未覆盖范围

- 真实 Windows Credential Manager 故障注入、第三方 MCP OAuth、多渠道收费模型对话、生图／高德 API 账号权限和配额。
- 干净机器安装升级、真实网络在线更新、跨实体显示器、完整 WebView2 手写触控／编辑链路和长期动画性能。
- 真实大型旧库迁移、忙文件／损坏历史恢复、网关安全缓冲／重路由、超长 Diff／活动性能。
- 图片／PDF 仍由 app-server 完整返回后判断预览大小，尚无源端分段读取；第三方网关工具图片续答问题不能宣称由内核升级解决。
- Images 编辑、多参考图和遮罩语义未完成真实服务验收；当前遮罩参数没有进入请求，不能使用它宣称局部编辑成功。

## 最近发布

版本 [v0.2.0](https://github.com/xxxxxxxxxxxxxxxxxxx20gex/codex-shell/releases/tag/v0.2.0)，日期 2026-11-02；`release/v0.2.0` 与 `v0.2.0` tag 绑定同一个发布提交。资产为 `codex-shell_0.2.0_x64-setup.exe`、同名 `.sig` 和 `latest.json`，使用 Core 0.160.1，Updater 公钥与地址保持不变。

本机 `pnpm release:verify release-artifacts/v0.2.0` 通过，安装器 SHA-256 为 `a0ebcf4f482de464c5cb05c6bcced56b22ddd7172bda3275b8679526e3e49e86`。发布验证不等于干净安装或真实客户端在线升级验收；未覆盖范围见上文。

升级前关闭 CS 并备份独立 CODEX_HOME；已有用户 Skill 不自动覆盖。历史版本资产与详细验证过程由 Git 和对应 Release 保留。
