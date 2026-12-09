# dsh-dev-launcher

DSH 插件：把原来的 Windows 桌面启动器简化成侧边栏里的一个面板 —— 扫描工作区里的 `package.json`、手动配置端口、启动/停止项目（单个，或一键启动/停止整个工作区），控制台直接显示在面板里。

## 结构

| 文件 | 作用 |
| --- | --- |
| `index.js` | Host 入口：注册 `/dsh-dev-launcher/api/*` 路由，持有进程管理器 |
| `src/host/http.js` | 路由表、同源信任围栏、JSON 收发 |
| `src/host/scan.js` | 工作区扫描：找出带 `scripts` 的 `package.json` |
| `src/host/procs.js` | 启动/停止（单个或批量）进程、内存控制台环、端口占用检查 |
| `src/host/store.js` | `$DSH_HOME/dev-launcher/projects.json` 的启动项读写 |
| `src/host/workspaces.js` | 工作区解析（面板标签与 `dev_launcher` 工具共用同一份 id / 标题 / 路径） |
| `src/host/tools.js` | 面向 Agent 的 `dev_launcher` 工具：列出项目、读控制台、单个/批量启停 |
| `skills/dev-server-cycle/SKILL.md` | 随插件分发的「停 → 改 → 启」工作流 skill |
| `scripts/install-skill.mjs` | 手动把 skill 装进 DSH skill 目录（只 clone 仓库时用） |
| `client.js` | 浏览器半：侧边栏图标 + 主面板页面（纯 JS，无构建步骤） |
| `locale/` | 插件列表里的标题与说明 |
| `docs/DETAIL.md` | 插件详情页文档 |

## 安装

已发布到 npm 后，其他用户可以直接按名字安装：

- **Web 界面**：左侧「插件」页 →「添加插件」→ 输入 `dsh-dev-launcher`（也可以写 `dsh-dev-launcher@0.6.0` 锁定版本）。
- **CLI**（非 Desktop 管理的 profile）：`dsh plugin --profile <profile 名> add dsh-dev-launcher`。

安装要求 DSH ≥ `0.2.2-rc.1`（`package.json` 的 `engines.dsh` 会在安装前校验）。插件管理会用 profile 目录里的 pnpm 拉包，适用当前配置的 registry；国内镜像还没同步到新版本时，可以换官方源或指定 `--registry`。

本地开发也可以直接装目录：

```powershell
dsh plugin add D:\WorkSpace\dsh-dev-launcher
```

安装后新开一个会话（Host 代码在重启 DSH 后才加载），左侧边栏会出现「开发启动器」图标。

## 工具

Host 半边注册了一个 `dev_launcher` 工具，Agent 可以在对话里读同一份内存控制台：

```text
dev_launcher({ action: "list", workspace: "D:\\WorkSpace\\karasu" })
dev_launcher({ action: "logs", project: "karasu-api", lines: 60 })
dev_launcher({ action: "start", project: "karasu_web" })
dev_launcher({ action: "stop-all", workspace: "D:\\WorkSpace\\karasu" })
dev_launcher({ action: "start-all", workspace: "D:\\WorkSpace\\karasu" })
```

工具结果以文本返回，直接出现在对话里；`logs` 同时按行数和约 12000 字符做上限。`start-all` / `stop-all` 用 `workspace` 把范围限定在一个工作区——可以传工作区 id、名称或目录路径（绝对路径最稳），不传就是全部工作区；适合「改后端前先停、改完再起」，避免 dev server 的 watcher 反复重启。

## 端口被占用时

点「启动」时如果端口已被占用，面板会先列出监听该端口的进程（名称 + PID）再让你确认：

- **取消**：什么都不做；
- **结束并启动**：结束这些进程、等端口释放后再启动。占用者如果是本插件管理的另一个项目，会先走正常的停止流程，状态和日志保持准确；
- Host 只按端口重新发现占用者，不接受客户端传 PID；DSH 自身和系统进程（PID 0/4）不会被结束；
- 结束的是整棵进程树（Windows `taskkill /T /F`，macOS/Linux 先 SIGTERM 必要时 SIGKILL），占用进程未保存的数据会丢失，所以确认框里有一条红色提示。

AI 侧对应的 `dev_launcher` 工具用 `force: true` 做同样的事，参数说明要求只在用户明确同意结束那个进程时使用。

## 随插件分发的 skill

`skills/dev-server-cycle/SKILL.md` 是「改后端 / 大范围改动前先停、改完再起」的工作流说明。Host 入口启动时会读这个文件，并通过 `ctx.skills.register()` 注册成运行时 skill：

- **装了本插件**：重启 DSH 后，任何工作区的会话都会在 skill 目录里看到 `dev-server-cycle`，不需要手动导入；也可以直接说「按 dev-server-cycle 的流程来」。
- **只 clone 了仓库、没装插件**：一条命令装进用户 skill 目录（默认 `$DSH_HOME/skills`，没有就用 `~/.dsh/skills`）：
  ```powershell
  npm run skill:install
  # 也可以指定目录，或装进某个项目（只在该项目的会话里生效）
  node scripts/install-skill.mjs --dir D:\custom\skills
  node scripts/install-skill.mjs --project D:\WorkSpace\karasu
  ```
  手动复制 `skills/dev-server-cycle` 到 `<DSH_HOME>/skills/` 同样有效；文件系统 provider 会自动发现新文件，不用重启。
- **重名优先级**：项目 `.dsh/skills` > 插件运行时注册 > 用户 `$DSH_HOME/skills`。同时存在插件版和手动副本时，插件版生效；想让手动副本盖过插件版，就放进项目的 `.dsh/skills/`。

## 发布（维护者）

```powershell
npm login --registry https://registry.npmjs.org/
npm publish
```

`package.json` 已声明 `publishConfig.registry`，发布固定走 npmjs，不受本机 `npmmirror` 配置影响。发版流程：

```powershell
npm version patch          # 或 minor / major，同时打 tag
git push --follow-tags
npm publish
```

发布前可先干跑一次确认打包内容：`npm pack --dry-run`。

## 配置

插件行的 `config` 可调：

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `scanDepth` | 3 | 从工作区根目录往下扫描的层数 |
| `maxLogLines` | 600 | 每个项目在内存里保留的控制台行数 |
| `maxCandidates` | 200 | 一次扫描最多返回的 `package.json` 数量 |

## 开发

纯 ESM + 原生 `__ModuleLoader__` 客户端模块，没有构建步骤。改完 `client.js` 后在插件管理里重新加载，Host 改动（含 `skills/*/SKILL.md`，因为它由 Host 启动时读取）需要重启 DSH。注意插件注册的是运行时 skill，优先级高于用户目录的副本，所以调试 skill 时如果两份同时存在，改用户目录那份不会生效。

```powershell
node --check client.js
node --check index.js
```
