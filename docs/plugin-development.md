# 栖舟内置 UI 插件开发规范（API v1）

适合有独立界面、配置或窗口的工作台功能。插件可以独立开发、测试、打包，由栖舟审核后显式注册并重新构建。它不是 Skill、MCP 或 Core 插件；不扫描目录、不运行下载的脚本，也不支持运行时安装。共享主窗口的代码具有相同的 WebView 权限，错误隔离不等于安全沙箱。

## 从一个页面开始

仓内可放在 `src/features/notes/`。仓内和独立仓库都用 `import type` 引入 `@xizhou/plugin-api`。宿主的 [tsconfig.json](../tsconfig.json) 将该名称映射到[公共类型包](../src/plugins/api)，包括独立插件 `.d.ts` 中的引用。独立仓库开发时可执行 `pnpm add -D ../xizhou/src/plugins/api`（按实际相邻路径调整）。这是私有的纯类型包，无运行时代码。

```tsx
import { Notebook } from "lucide-react";
import type { PluginPageProps, ShellPlugin } from "@xizhou/plugin-api";

function Notes({ onClose }: PluginPageProps) {
  return <section className="workspace-page" aria-label="笔记">
    <div className="workspace-page-content">
      <button type="button" onClick={onClose}>返回会话</button>
      <h2>笔记</h2>
    </div>
  </section>;
}

export const notes = {
  apiVersion: 1, id: "notes",
  page: { label: "笔记", Icon: Notebook, Panel: Notes },
} as const satisfies ShellPlugin;
```

1. 独立包导出 ESM 和 `.d.ts`，使用 React 19、`@types/react` 19、`lucide-react` 1；把 React 和图标库作为 peer，构建排除 `react`、`react/jsx-runtime`、`lucide-react`，避免重复运行时。其他 TypeScript 工程消费声明时也要提供匹配版本的公共类型包或等效 `paths` 映射。样式随入口加载。独立测试时自行传入 `onClose` 和模拟订阅函数。
2. 宿主引入仓内入口或已构建的包（本地联调可用 `pnpm add ../notes`）。在[注册表](../src/plugins/registry.tsx)导入 `notes`，将列表改为 `createPluginHost([desktopPet, notes])`。纯 UI 插件无需修改 App、事件生产者、Rust 或其他插件。正式接入须确保干净检出也能还原依赖，不提交开发机路径。
3. 在插件根目录维护 `README.md`，将链接加入[文档地图](README.md)。移除时同步移除注册、依赖、权限与导航，说明已存数据去向，不自动清空用户数据。

## 按需加载与重试

静态入口沿用 `Panel: Notes` 或 `View: NotesWindow`。需要分包时，使用类型包 1.1 起支持的 `Panel: { load: () => import("./Notes") }` 或 `View: { load: () => import("./NotesWindow") }`，模块默认导出对应组件。注册仍为 `apiVersion: 1`。

传加载函数，不要传预先创建的 `React.lazy` 实例或缓存失败的 Promise。首次挂载时宿主调用加载函数，普通重渲染不重复请求。点击「重试」时仅重新挂载失败的入口并重新调用加载函数，不刷新工作台；若资源本身仍不可用，用户可返回会话或关闭独立窗口。

## 边界与生命周期

- [类型声明](../src/plugins/api/index.d.ts)是唯一接口定义。保留字 `main`、`conversation`、`skills` 不可作插件 ID，窗口标签保留 `main`。二者各自唯一，均以小写字母开头，仅用小写字母、数字和短横线。按注册顺序保留首个有效项，不支持的版本、无效或重复项跳过并报告。增量能力使用可选字段；破坏性变化升级 `apiVersion`，同步升级使用方和测试。
- `page` 生成左栏入口，`Panel` 接收 `onClose` 和可选的 `askAgent`。`widgets.welcome` 和 `widgets.conversationDock` 分别面向欢迎页和已有对话。只声明需要的入口。页面和挂件切换时可卸载，跨视图状态放在自己的 `Provider` 内。遵循[布局契约](../DESIGN.md#built-in-plugin-surfaces)，样式限于插件自己的类名，不定位其他插件或工作台 DOM。
- 类型包 1.7 起，长时编辑器可在打开时调用 `setRetained?.(true)`，退出和卸载清理时释放（`false`）。仅切换导航时宿主保留同一页面，传入 `active=false` 并隐藏、禁用交互；回到前台再恢复。页面应停止不可见的试播，不抢焦点或接管全局快捷键。普通页面默认切走即卸载。此机制不提供跨重启持久化。
- `Provider` 挂在主窗，必须渲染 `children`。模块顶层只声明，不启动任务。用 effect 注册并返回清理函数，取消定时器、监听与未完成请求，忽略迟到结果；支持 StrictMode 的重复挂载。关闭时停止无用工作。`window.View` 在独立窗口运行，不继承主窗 Provider，不加载工作台；跨窗口只传必要数据。
- 宿主隔离渲染、生命周期错误和等待加载的组件。页面可重试或返回，窗口可重试或关闭，挂件失败时隐藏。插件自行处理异步请求、用户操作错误和加载反馈；宿主无法隔离模块顶层异常、阻塞主线程或全局样式污染。

## 插件对话

类型包 1.5 起，主窗页面可在用户主动提交时调用 `askAgent({ prompt, instructions, tools, signal })`，返回本轮助手文本。宿主负责连接和回合生命周期，插件负责定义业务操作。未提供该能力时保留手工操作。仅可信编译期插件可用，不向主聊天、侧聊、挂件或独立窗口全局注册工具。

- 默认跟随主对话。类型包 1.6 起，页面可渲染 `renderModelPicker?.({ scope: "编排", disabled: pending })`。宿主管理当前页的选模、推理强度和渠道隔离；插件不读取渠道配置，也不向 `askAgent` 传入模型参数。选择器缺失时仍可用默认模型。
- 提交时按当前选择创建只读临时线程，不继承主会话历史。每个客户端同时限一次插件请求；回合等待 120 秒，最多 12 次插件工具调用。协议归属和释放见[客户端状态](status/app-server-client-status.md)。
- 插件提供带业务前缀的 `PluginTool`：`name`、`description`、`inputSchema` 和同步 `call(unknown): string`。回调自行校验参数；抛出可修正的错误时宿主返回失败结果给模型。不要在回调里直接写入正式配置，先更新临时副本，成功结束且原数据未变再合并。模型文本不作为执行指令或操作成功的依据。
- 只发送任务所需数据，避免文件内容、路径和凭据。用户取消、页面卸载、业务目标切换（不含保留页面时的导航）和并发手改都应中止 `AbortSignal` 并丢弃迟到结果。测试需要覆盖失败、撤销、跨线程隔离及释放。参考[工具定义](../src/features/desktopPet/workshop/designTools.ts)和[调用方](../src/features/desktopPet/workshop/DesignChat.tsx)。

## 工作台事件

从 `PluginProviderProps` 取 `subscribe`，例如 `useEffect(() => subscribe(["turnCompleted"], onDone), [subscribe, onDone])`。回调只收到订阅的名称，不含原始消息、会话 ID、路径或凭据。单次订阅去重，取消后不再接收；回调抛错或拒绝不影响其他订阅。不要依赖所有事件都有本插件对应的配置。

类型包 1.2 起增加 `WorkspacePhase`，1.3 增加主输入区编辑事件，1.4 增加主会话工作项开始信号，注册仍用 `apiVersion: 1`。订阅包含当前阶段时会立即收到一次该阶段，后续随当前主会话状态变化更新。其余均为瞬时事件，不回放。切换到同阶段的另一个会话不保证再次通知。

| 事件 | 触发条件 |
| --- | --- |
| `working`、`waitingOnApproval`、`waitingOnUserInput`、`idle` | 持续阶段：执行、等待审批、等待回答、无活动回合；同时等待时审批优先 |
| `newConversation` | 工作台切入新对话，不代表 Core 已创建线程 |
| `typingStarted`、`typingStopped` | 主输入区开始编辑非空文本时通知一次，停输 2 秒、失焦、清空、换会话或离开对话页时结束。不发送输入内容或逐键事件，恢复草稿不触发。 |
| `messageAccepted` | 内核确认当前主会话的用户消息，不是点击发送 |
| `considering`、`producing` | 当前主会话 `item/started` 中推理、网页搜索对应前者，助手消息、命令执行、文件修改对应后者。不转发内容或增量，不保证成对，不能用来判断回合结束。 |
| `turnCompleted`、`turnFailed`、`turnInterrupted` | 当前主会话的回合结束通知，分别对应成功、失败或带错误、中断 |
| `longRunning` | 同一回合连续执行三分钟后一次；等待或切换回合重新计时 |
| `threadArchived` | 收到会话归档通知 |
| `threadDeleted` | 收到会话永久删除通知，非归档 |
| `undo` | 当前会话回退、撤回排队消息或草图撤销 |

插件不导入 App、会话控制器、Runtime 客户端或其他插件的内部模块。新事件须有实际用户场景，在工作台语义边界发布并补生产者测试；单插件动作留在插件内。

## 数据与原生能力

配置使用稳定的插件命名空间，自行校验、限制容量、迁移旧值，缺项只补默认，不重置已有偏好。不得读取或导出渠道密钥。纯 UI 无须原生权限；确需系统能力时，按[桌宠模块](../src-tauri/src/desktop_pet.rs)组织自己的 Tauri 插件及生命周期，`lib.rs` 只注册 `init()`。在 [build.rs](../src-tauri/build.rs)声明命令，按[窗口](../src-tauri/capabilities)最小授权，调用 `plugin:<原生名>|<命令>`。Rust 校验写入方和参数；新窗口只授所需命令及必要的关闭权限。

## 交付清单

- 插件自己的 `README.md` 至少说明：功能和入口、配置与默认值、所用事件与权限、数据位置与清理、限制与失败恢复、验证命令。没有的能力不必凑章节。功能变化由同一改动同步说明，独立仓库链接到与接入版本对应的文档。参考[桌宠](../src/features/desktopPet/README.md)。
- 独立测试正常操作、取消、失败恢复、旧配置和卸载清理；在宿主跑 `pnpm exec vitest run src/plugins tests/plugins` 及 `pnpm test:quality`。前者覆盖入口重试及本页示例生成声明后的严格类型检查。确保无注册拒绝，与其他插件共存时草稿、订阅和路由互不干扰。
- 遵循[界面设计与验收规范](../AGENTS.md#ui-设计规范)。有原生能力时使用 `pnpm desktop:build` 实测窗口和权限，记录未覆盖边界；浏览器模拟不代替原生验收。
