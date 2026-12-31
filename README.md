# delete-session

按工作区管理已归档会话并永久删除单个已归档会话的 DSH 插件。

A DeepSeek Harness (DSH) plugin to browse archived sessions by workspace, preview messages, export or import session logs, unarchive, and permanently delete archived sessions one at a time.

## 功能

- **分组浏览与检索**：左侧栏新增 **已归档会话** 入口，按工作区分组展示归档会话，支持按标题、会话 ID 或工作目录搜索，按更新时间或存储占用排序与折叠。
- **状态识别**：显示每条会话的存储占用与最后更新时间，标记 **使用中**（进程正在使用，拒绝删除）与 **存储已缺失** 条目。
- **单条确认删除**：删除弹窗展示会话概要与前 3 条消息预览，提供 **导出并删除** 与 **删除** 两个操作；仅支持单会话粒度删除，避免误删。
- **取消归档与导入导出**：支持将归档会话恢复到正常列表、下载会话持久化文件原件，以及重新导入此前导出的会话文件（存在相同 ID 会话时拒绝覆盖）。
- **Agent 工具**：注册 `list_archived_sessions`、`delete_archived_session`、`import_session` 三个查询与单会话维护工具。

## 安装

在 `dsh-market` 搜索 `dsh-delete-session` 安装，或通过命令行安装：

```bash
# Release 预构建包（推荐）
dsh plugin --profile web add https://github.com/lancelotlee/dsh-delete-session/releases/download/v1.0.0/delete-session-1.0.0.tgz

# 从 GitHub 源码安装
dsh plugin --profile web add github:lancelotlee/dsh-delete-session
```

安装后重启 DSH 并强制刷新页面（`Ctrl+Shift+R`），左侧栏即可看到 **已归档会话** 入口。

## 兼容与说明

- 要求 `DSH >= 0.3.0-rc.2`、`Node.js >= 20`。
- 删除操作不可撤销；标记为 **使用中** 的会话需先关闭对应窗口或重启 DSH 后再执行删除。
- 仅删除选中的会话自身，不级联删除关联的子代理会话。
- 较旧格式（如 format v0）的会话无法读取消息预览，存储概要查看、导出与删除仍可正常使用。
