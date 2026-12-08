# dsh-dev-launcher

DSH 插件：把原来的 Windows 桌面启动器简化成侧边栏里的一个面板 —— 扫描工作区里的 `package.json`、手动配置端口、启动/停止项目，控制台直接显示在面板里。

## 结构

| 文件 | 作用 |
| --- | --- |
| `index.js` | Host 入口：注册 `/dsh-dev-launcher/api/*` 路由，持有进程管理器 |
| `src/host/http.js` | 路由表、同源信任围栏、JSON 收发 |
| `src/host/scan.js` | 工作区扫描：找出带 `scripts` 的 `package.json` |
| `src/host/procs.js` | 启动/停止进程、内存控制台环、端口占用检查 |
| `src/host/store.js` | `$DSH_HOME/dev-launcher/projects.json` 的启动项读写 |
| `src/host/tools.js` | 面向 Agent 的 `dev_launcher` 工具：列出项目、读控制台、启停 |
| `client.js` | 浏览器半：侧边栏图标 + 主面板页面（纯 JS，无构建步骤） |
| `locale/` | 插件列表里的标题与说明 |
| `docs/DETAIL.md` | 插件详情页文档 |

## 安装

在 DSH 的「插件 → 添加插件」里选择这个目录，或在当前 profile 执行：

```powershell
dsh plugin add D:\path\to\dsh-dev-launcher
```

安装后新开一个会话，左侧边栏会出现「开发启动器」图标。

## 工具

Host 半边注册了一个 `dev_launcher` 工具，Agent 可以在对话里读同一份内存控制台：

```text
dev_launcher({ action: "list" })
dev_launcher({ action: "logs", project: "karasu-api", lines: 60 })
dev_launcher({ action: "start", project: "karasu_web" })
```

工具结果以文本返回，直接出现在对话里；`logs` 同时按行数和约 12000 字符做上限。

## 配置

插件行的 `config` 可调：

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `scanDepth` | 3 | 从工作区根目录往下扫描的层数 |
| `maxLogLines` | 600 | 每个项目在内存里保留的控制台行数 |
| `maxCandidates` | 200 | 一次扫描最多返回的 `package.json` 数量 |

## 开发

纯 ESM + 原生 `__ModuleLoader__` 客户端模块，没有构建步骤。改完 `client.js` 后在插件管理里重新加载，Host 改动需要重启 DSH。

```powershell
node --check client.js
node --check index.js
```
