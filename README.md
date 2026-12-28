# MemGraph for Codex

<img src="dist/assets/logo.svg" alt="MemGraph" width="78" height="78" />

[English](README_EN.md) · [开发说明](CONTRIBUTING.md) · [MIT](LICENSE)

MemGraph 在本机保存个人偏好和项目约定。新对话、用户发消息和上下文压缩后，Codex 可以自动召回相关记忆。打开图谱即可查看来源、审核候选项、纠正冲突或编辑记忆。

<p align="center">
  <img src="docs/screenshots/motion.gif" alt="从六维点阵总览进入经验主题，查看记忆关联并打开待审收件箱" width="72%" />
  <img src="docs/screenshots/sidebar.png" alt="Codex 窄侧栏中的双列总览" width="24%" />
</p>

## 界面预览

演示使用模拟数据，包含 1,000 条经验。点击主题查看记忆和直接关系，也可以在列表中搜索。[查看静态总览](docs/screenshots/dashboard.png)

| 从主题进入图谱 | 在列表中检索 |
| --- | --- |
| ![经验分类中的 36 个主题](docs/screenshots/topics.png) | ![按分类和关键词筛选记忆](docs/screenshots/list.png) |
| **审核候选记忆** | **设置图谱存储位置** |
| ![在待审抽屉中检查和批准记忆](docs/screenshots/inbox.png) | ![自定义数据目录与自动召回设置](docs/screenshots/settings.png) |

## 安装

从 [GitHub Releases](https://github.com/syutenjun/Codex-MemGraph/releases/latest) 下载 `Codex-MemGraph-0.3.2.zip`。需要 Node.js 20 或更高版本，以及支持 `codex plugin` 的 Codex CLI。请把完整目录保存在固定位置，本地插件市场会引用该目录。

**Windows** 下解压后双击 `install.cmd`。也可以在 Windows、macOS 或 Linux 的项目根目录运行以下命令。

```sh
codex plugin marketplace add .
codex plugin add memgraph@memgraph-local
```

在桌面端的设置中打开 **Hooks**，或在 Codex CLI 输入 `/hooks`，查看并信任 MemGraph 的 `SessionStart` 和 `UserPromptSubmit`。二者都运行插件包中的 `hook.mjs`。启动新的本地对话。

从旧版升级时，将新版解压到原安装目录，重新运行安装命令或 `install.cmd`，再检查两个 Hook 的信任状态。原有图谱可直接使用。

### 固定到桌面端侧栏

Windows 安装器会尝试把 MemGraph 的「个人记忆」固定到左侧导航栏。固定工具需要带 `node:sqlite` 的 Node.js 22.13 或更高版本。它只修改当前本地账号在 `$CODEX_HOME/.codex-global-state.sqlite` 中的侧栏显示偏好。该格式属于桌面端内部实现，客户端升级或账号同步可能影响显示。

如果安装时桌面端尚未发现插件，可先在 PowerShell 中打开一次图谱。图谱加载后，完整退出桌面端，在项目目录执行固定命令，再重新打开桌面端。

```powershell
Start-Process 'codex://plugins/memgraph@memgraph-local/app/open_memory_graph'
node scripts/sidebar.mjs --pin
```

运行 `node scripts/sidebar.mjs --status` 查看本地偏好，运行 `node scripts/sidebar.mjs --unpin` 撤销固定。多个本地账号、已有同步布局或固定位置已满时，请在客户端中管理侧栏。

## 第一次使用

1. 在项目中说「请记住，本仓库以后必须用 npm 安装依赖。」
2. 说「打开我的个人记忆图谱」，在 **待审** 中批准这条记录。使用命令行时也可以说「查看当前项目的待审记忆」，再明确要批准的条目。
3. 说「请记住，本仓库以后必须用 pnpm 安装依赖。」在待审箱检查冲突，选择 **覆盖**。
4. 在同一项目新建对话，询问「这个项目怎么安装依赖？」旧规则会保留在覆盖关系中，自动召回只采用已生效的规则。

待审收件箱从右侧展开。点击遮罩或按 Esc 可关闭。图谱支持深浅主题、项目筛选、搜索、编辑、关系查看和 JSON 备份。支持 MCP Apps 的桌面客户端可以打开图谱。命令行中使用 `memory_search`、`memory_review` 和 `memory_stats` 查询与审核。

## 六类记忆

工作流记录做事方法，用户记录个人偏好与背景，项目记录仓库约定，纠正记录明确的行为约束。决策和经验帮助你回顾为什么选了某个方案，以及什么办法已经验证有效。

| 分类 | 可以对 Codex 说 | 自动捕获的默认范围 |
| --- | --- | --- |
| 决策 | 我们决定采用 SQLite，因为需要离线运行。 | 当前项目 |
| 经验 | 经验：SQLite 写入出现锁等待时，缩短事务后测试通过。 | 全局，写明「本项目」时仅限当前项目 |

在待审箱批准后，试着问「这个项目当初为什么选 SQLite？」或「遇到 SQLite 锁等待有哪些经验？」图谱中可以按分类筛选。在决策详情里选择「依据」，连到支撑这项选择的经验。方案变化时，审核新决策并选择覆盖，旧决策可沿关系查看。

使用 MCP 时，`memory_search` 的 `categories` 可传入 `["decision"]` 或 `["experience"]`。用 `memory_link` 的 `uses` 从项目连接到决策，用 `derived_from` 从决策连接到经验。具体依据由你确认。

## 浏览和搜索大图谱

1. 在 **总览** 用顶部的 **全部、全局、项目** 选择范围。点 **项目** 后可指定仓库。六块点阵面板显示当前范围内的生效数量和主题或记忆摘要，点击即可进入分类。
2. 切换到 **图谱** 可以直接打开记忆，或点分类进入。分类超过 8 条时按实体标签聚合。每条记忆只计入一个主题，优先选择多条记录共用的具体标签。缺少标签的记录归入 **未标注**。主题随筛选和标签变化，原始分类和标签保持不变。
3. 进入主题后，记忆围绕主题展开，每页最多 20 条。窄侧栏采用上下分支，每页最多 6 条。点一条记忆查看直接关系，沿 **依据** 或 **覆盖纠正** 查看相关记录。点 **返回** 或按 Esc 逐层返回。
4. 点击下方放大镜，输入关键词后回车。搜索覆盖当前项目范围、可见分类或已进入的主题中的所有页面。多个词用空格分隔。命中和关联分别计数，每页最多补充 6 条范围内的直接邻居。点搜索结果旁的 **×** 恢复原页及缩放。
5. 切换到列表，按分类和关键词筛选标题、正文、标签或项目路径。列表每页最多 36 条。

**仅焦点** 模式在悬停或选中记忆时绘制相关连线和标签。每条记忆最多采用 6 条自动关系。工作区、Windows 等宽泛标签本身不足以自动建边。单个具体标签在同一工作区超过 12 条记忆中出现时，需要另一个共同的具体标签。手动关系、决策依据和覆盖历史单独保留。旧图谱在读取时筛选自动关系，JSON 备份保留原始关系。

自动召回优先采用直接命中，每条用户消息默认最多注入 6 条记忆。

## 记忆范围

- 个人偏好默认全局。提到「本仓库」「这个项目」「当前工作区」等明确范围时，自动提取的约定归入当前项目。候选项默认先经过审核。
- 自动召回按 Git 工作树根目录的完整路径隔离项目。独立的 Git 工作树分别保存项目记忆。缺少 Git 根目录时使用会话工作目录。
- 手动调用项目工具时传入 `workspace` 绝对路径。插件服务在安装目录启动，未提供路径时默认检索全局。只有显式指定 `scope: "all"` 才跨项目检索。图谱的「全部」视图可浏览所有项目。
- 只读索引 `$CODEX_HOME` 和项目根目录中的 `AGENTS.md`，同级非空 `AGENTS.override.md` 优先。手写规则由 Codex 加载，图谱用它们提供查阅和搜索。更改后可点击 **刷新规则**。
- 会话内按节点版本去重。压缩上下文时重置去重记录，重新召回优先级较高的记忆。主开关可以暂停自动捕获和召回。

## 数据与隐私

### 更改图谱存储位置

默认数据目录为 `$CODEX_HOME/memgraph`，通常是 `~/.codex/memgraph`。图谱与 Codex 自带的记忆分别管理。

1. 打开右上角 **设置**，在 **图谱存储位置** 填入专用本地文件夹的绝对路径，例如 `D:\工作资料\MemGraph`。目标可以是新建目录或已有空目录，请选择独立于当前数据目录的位置。
2. 点击 **保存配置**。MemGraph 复制图谱、配置（含已保存的服务密钥）、会话记录、Hook 状态和事件日志。校验成功后，图谱与自动召回共用新目录。原目录保留切换时的副本，之后的更改写入新目录。请妥善保管两处数据。
3. 再次打开设置可查看生效路径。迁移失败时继续使用原目录。目标已有文件、为磁盘根目录、网络共享或包含符号链接时，请改用其他目录。

路径记录保存在 `$CODEX_HOME/memgraph-location.json`。启动参数 `--data-dir=...` 的优先级最高，其次是环境变量 `MEMGRAPH_DATA_DIR`、界面设置、默认目录。通过启动参数或环境变量指定时，路径在界面中只读。

### 数据文件

| 文件 | 内容 |
| --- | --- |
| `graph.json` | 已生效、待审、已覆盖的记忆及图谱关系、规则索引和项目路径 |
| `config.json` | 外观、捕获、召回与可选向量服务配置 |
| `sessions/` | 按会话和项目区分的已注入节点 ID 及更新时间 |
| `hook-status.json`、`events.jsonl` | 最近触发时间、注入计数和记忆操作记录 |

默认使用本地中英文分词、BM25 和图谱检索。Hook 只从当前消息中提取候选项。召回的文本会作为上下文交给 Codex。开启可选向量检索后，手动新增、单条批准或检索时会向配置的服务发送相应文本。服务密钥保存在本机配置文件中。请妥善保管数据目录与导出的图谱。

## 卸载

```sh
codex plugin remove memgraph@memgraph-local
codex plugin marketplace remove memgraph-local
```

本地记忆数据保留在原目录中。

## 项目来源

本项目基于 [AGY-Memgraph](https://github.com/syutenjun/AGY-Memgraph) 开发，针对 Codex 的插件、Hook 和 MCP Apps 进行了适配，沿用 [MIT 许可证](LICENSE)。
