# delete-session

查看已归档会话（按工作区分类）并永久删除已归档会话的 DSH 插件。

A DeepSeek Harness (DSH) plugin to view archived sessions grouped by workspace, search and sort by time or size, preview prefix messages, export or import raw session logs, unarchive, and permanently delete archived sessions one at a time with live-session guards and three companion agent tools.

## 功能

- 左侧栏提供 **已归档会话** 入口，点击后在中央主面板打开管理页面；列表按工作区分组展示
  工作区注册表归档集合中的会话，不属于任何工作区的会话归入 **未分组** 分组，
  组内按最后更新时间倒序排列。
- 头部搜索框按标题、会话 id、工作目录做不区分大小写的子串过滤；排序控件按时间或
  占用两个维度排序，各含正序与倒序（时间从新到旧为默认），排序作用于分组内部；
  分组可折叠；单组超过 50 行时逐批挂载，用 **显示更多** 按钮继续加载。
- 每行显示会话标题、最后更新时间、工作目录、存储占用（B/KB/MB）与事件条数；
  组头显示占用合计；归档集合中已无存储数据的条目显示 **存储已缺失** 标记。
  会话仍加载在 DSH 进程中（例如正被某个窗口打开）时，行上显示 **使用中** 标记，
  此时删除会被拒绝：先关闭打开它的窗口（或重启 DSH）再删除；此状态下导出仍可用。
- 每行提供三个操作：**导出**（有存储时显示，下载持久化文件原件）、**取消归档**
  （把会话移出归档集合恢复到正常列表）、**删除**。
- 头部提供 **导入会话** 入口：选择此前导出的产物文件（文件名可任意），从产物头记录
  读取会话 id 与工作目录，按存储布局恢复进会话存储并重新登记归档；
  同 id 会话已存在时拒绝、绝不覆盖。
- 单条删除：**删除** 按钮弹出确认对话框，展示会话 id、创建与更新时间、工作目录、占用、
  事件数与最多 3 条消息预览（用户/助手角色与截断文本）。动作区提供 **导出并删除** 与
  **删除** 两个按钮：**删除** 直接执行删除；**导出并删除** 先把持久化文件写入用户选择的
  保存位置（保存取消或保存失败都不删除），文件写入完成后才执行删除。
  对话框内焦点受到约束：Tab 与 Shift+Tab 的移动在对话框内循环，
  对话框关闭后焦点交回触发删除的按钮。
- 删除语义：移除会话的持久化存储目录，从所属工作区解绑该会话，向客户端广播
  `api-session/removed` 事件，并把会话 id 从工作区归档集合中清除。
  会话仍加载在 DSH 进程中时拒绝删除：先关闭打开它的窗口（或重启 DSH）再重试；
  存储目录已不存在时清除工作区与归档集合中的引用并通知客户端。删除无法撤销。
- 删除入口为单会话粒度：面板逐行删除、HTTP 路由请求体携带单个 sessionId、
  agent 工具接收单个 id；没有批量删除、多选删除与按工作区分组删除。

**宿主路由**（声明 auth: 'required' 并仅允许 owner Peer 访问，未鉴权返回 401，来源受限或非 owner 返回 403）：

- `POST /delete-session/api/info`：批量查询会话持久化快照概要
  （stored、live、sizeBytes、eventCount、createdAt、cwd），只读。
- `POST /delete-session/api/preview`：查询会话前缀消息片段（最多 3 条用户/助手消息，
  每段截断 200 字符），只读。
- `GET /delete-session/api/export?sessionId=...`：流式导出会话持久化文件原件
  （attachment 下载）；下载文件名以会话 id 加产物后缀构成，例如
  `<sessionId>.v4.jsonl.zstd`，每个下载可区分来源；未物化时返回 export-unavailable。
- `POST /delete-session/api/unarchive`：把会话移出归档集合（status: restored）。
- `POST /delete-session/api/import`：导入此前导出的会话产物（请求体为产物原始字节），
  恢复存储并登记归档；同 id 会话已存在时拒绝覆盖。
- `POST /delete-session/api/delete`：删除单个已归档会话。

**agent 工具**：

- `delete_archived_session`：永久删除单个已归档会话，参数为单个 sessionId，
  结果为 deleted / reference-cleared / failed 三态，
  失败码为 not-archived / session-live / storage-located-failed / delete-failed。
- `list_archived_sessions`：只读列出归档集合全部会话的存储概要、是否仍加载在 DSH
  进程中（live）与首条用户消息片段，不改动任何状态。
- `import_session`：按产物文件路径导入单个会话并登记归档；同 id 会话已存在时拒绝覆盖。

## 组成

| 文件 | 职责 |
|---|---|
| `index.js` | 宿主半侧：删除与导入实现、六条 HTTP 路由、三个 agent 工具 |
| `locate.js` | 会话存储目录定位原语（id 路径段编码与按目录名定位） |
| `client.js` | 浏览器半侧：`sidebar.panellist` 入口图标与 `main` 主面板（搜索、折叠、占用、预览对话框、导出、取消归档、删除） |
| `cordis.patch.yml` | 组合包 patch，插入 `delete-session` 插件行 |
| `locale/zh.json`、`locale/en.json` | 插件清单展示的标题与描述 |
| `icon.svg` | 插件图标 |

浏览器面板与 agent 工具共用宿主半侧的同一个单会话删除实现，一次调用只结算一个会话：
不在归档集合、会话仍加载在 DSH 进程中、存储目录无法定位这三类拒绝都不改动任何状态，
对应失败码 not-archived / session-live / storage-located-failed；
文件系统错误同样结算为 failed 结果，对应失败码 delete-failed 并附错误信息。

## 安装

- **插件市场**：在 `dsh-market` 或 DSH Web 插件页搜索 `dsh-delete-session` 安装并启用。
- **预构建 Release 包**（推荐，无需构建授权）：

```text
dsh plugin --profile web add https://github.com/lancelotlee/dsh-delete-session/releases/download/v1.0.0/delete-session-1.0.0.tgz
```

- **从 GitHub 源码安装**：

```text
dsh plugin --profile web add github:lancelotlee/dsh-delete-session
```

- **本地开发链接**：

```text
dsh plugin --profile web add link:/path/to/dsh-delete-session
```

安装或更新后重启 DSH 并强制刷新浏览器页面（Ctrl+Shift+R），左侧栏即出现 **已归档会话** 入口。

## Installation

Install from `dsh-market`, the pinned GitHub Release tarball, or GitHub source:

```text
dsh plugin --profile web add https://github.com/lancelotlee/dsh-delete-session/releases/download/v1.0.0/delete-session-1.0.0.tgz
# or from source:
dsh plugin --profile web add github:lancelotlee/dsh-delete-session
```

Restart DSH and hard-refresh the browser (`Ctrl+Shift+R`). The **Archived sessions** entry appears in the left sidebar.

## 依赖与兼容声明

宿主半侧用到的 `@deepseek-ai/dsh-tools` 与 `@deepseek-ai/dsh-session-format` 不随插件打包：
运行时经 DSH 安装映射解析到宿主自带的那一份，进程内保持单一副本。清单以
`peerDependencies` 声明两个包的最低版本范围，以 `engines.dsh` 声明最低兼容的 DSH 版本
（`>=0.3.0-rc.2`）。两者都由
安装器在安装与激活前校验，不满足 `engines.dsh` 的组合以 `incompatible-version` 拒绝。

## 局限

- 会话删除属于带外存储维护：持久化层本身不提供删除接口，本插件直接移除
  会话自有的存储目录，并依赖会话查询索引对已消失来源的自动对账。
- 仅删除所选会话自身，不级联删除其子代理会话；相关子会话可在列表中单独删除。
- 会话的投影缓存行属于派生数据，会在重建时被丢弃，插件不做清理。
- format v0 等旧格式的会话产物无法读取消息内容，预览与列表片段以错误信息
  （readError / snippetError）如实报告；其存储概要、导出与删除不受影响。
