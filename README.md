# ReloadWatcher

WPS 加载项：检测已打开的文档在磁盘上被外部程序修改，提示后重新载入。

WPS 原生只在**在线协作文档**被他人修改时给「是否刷新」提示，本地 docx/xlsx/pptx 被外部覆盖时没有感知。这个加载项补的就是这块。

典型场景：用脚本或 AI 批量改写文档、云同步覆盖了本地文件、同一份文件在别的编辑器里改过——WPS 里打开着的还是旧内容，你却在对着过期数据工作。

## 装

从 [Releases](../../releases) 下载 `ReloadWatcher-offline-<版本>.zip`，解压后：

| 平台 | 操作 |
|---|---|
| macOS | 双击 `install-mac.command` |
| Windows | 双击 `install-windows.bat` |
| Linux | `chmod +x install-linux.sh && ./install-linux.sh` |

装完**完全退出 WPS 再重新打开**（关窗口不算），功能区出现「文档更新」页签即成功。macOS 若提示「来自身份不明的开发者」，右键点脚本 → 打开。

不需要 Node.js，不联网，不常驻进程。

## 原理

1. 轮询取当前文档 `FullName` 的 `size + mtime`（`FileSystem.stat`），每 2 秒一次；
2. 检测到变化后等 600ms 让写入落盘，再比对一次，避免读到写了一半的文件；
3. 右侧滑出提示条，用户点「刷新最新版本」后 `Close(wdDoNotSaveChanges)` → `Documents.Open(path)`，并恢复光标位置；
4. 用户拒绝的版本记下来，同一 `size:mtime` 不再重复打扰。

WPS 没有「从磁盘重新载入本地文件」的 API（`Document.Reload` 只对超链接缓冲文档有效），所以刷新只能靠关闭再打开。代价：撤销栈清空、缩放/滚动位置不保留。

## 运行

```sh
node dev.js --open     # 或双击 start.command
```

会启动一个静态服务，把同一个 URL 分别注册给文字 / 表格 / 演示三个组件，并把 `publish.xml` 写进 WPS 的加载项目录：

```
http://127.0.0.1:3889/   ← wps / et / wpp 三项共用
```

三个组件本来就是同一份代码（运行时用 `detectType()` 区分宿主），共用一个端口即可。实测三个组件都能正常加载，不会因为 URL 相同而互相覆盖。

`publish.xml` 路径（macOS 两个容器都写一份，见下方说明）：

- macOS `~/Library/Containers/com.kingsoft.wpsoffice.mac.global/Data/.kingsoft/wps/jsaddons/publish.xml`
- macOS `~/Library/Containers/com.kingsoft.wpsoffice.mac/Data/.kingsoft/wps/jsaddons/publish.xml`
- Windows `%APPDATA%\kingsoft\wps\jsaddons\publish.xml`
- Linux `~/.local/share/Kingsoft/wps/jsaddons/publish.xml`

### macOS 的容器路径坑（实测）

`wpsjs` 自带的代码只写 `com.kingsoft.wpsoffice.mac` 这一个路径。但国际版 WPS（12.1.29182，数据目录 `wps_intl`）实际读取的是 **`.global` 容器**：

| 容器 | 内容 | 是否真实数据目录 |
|---|---|---|
| `com.kingsoft.wpsoffice.mac.global` | `office6/cfg/localconfig.data`、`office6/configs`、`wps/addons`、`wps/jsaddons`、`wps_intl/addons` | 是 |
| `com.kingsoft.wpsoffice.mac` | 只有 `wps/jsaddons`（`wpsjs` 自己 mkdir 出来的空壳） | 否 |

写错路径的表现是**服务端一条请求都收不到**，WPS 界面上也不会有任何报错。本工程的 `dev.js` 对两个路径都写，避免换机器后再踩。

另外：Mac 版 WPS 也有加载项管理入口，在**开发工具 → WPS 加载项**（`idMso=JsAddInsDialog`）。功能区没自动出现「文档更新」时，先去这里看条目在不在。

打开任一文档后，功能区应出现「文档更新」选项卡。

**日常使用走离线安装（见下方「分发给别人」），不需要任何服务。** 下面的 `dev.js` 只用于改代码后的即时调试。

## 功能区

「文档更新」页签下分三组，四个控件都是 `size="large"`，同一行等高对齐：

| 分组 | 控件 | 说明 |
|---|---|---|
| 检查 | 立即检查（放大镜图标） | 忽略「已忽略版本」限制，强制检查一次 |
| 检查 | 自动检查（眼睛图标，开关按钮） | 按下 = 轮询开启，弹起 = 已暂停，只保留手动检查 |
| 状态 | 状态按钮（图标随状态变） | 监测中（绿勾）/ 待更新（橙叹号）/ 已暂停（暂停符号）/ 不适用（斜线）。**点击弹出状态详情**：组件、当前文档、轮询间隔、最近检查时间、待确认文件 |
| 诊断 | 自检（感叹号图标） | 输出完整诊断：`FileSystem.stat` 可用性、元数据读数、ApiEvent、功能区与提示条连接状态、备份能力 |

图标是 SVG，放在 `assets/`，路径相对加载项根目录，由 `getImage="OnGetImage"` / `getImage="OnGetStateImage"` 回调返回。基础图形用 WPS 的皮肤 class（`.skinbaseLight` 灰 / `.skinthemeDark` 蓝）而不是写死颜色，这样切换深色主题时不会消失；只有状态色（绿 `#2e9e5b`、橙 `#d9822b`、灰 `#6b7280`）是固定值，因为它们承载语义。

状态按钮的标签只显示**类别**、不带时间，避免每轮轮询都重绘功能区；类别变化时才 `InvalidateControl('btnStatus')`。所有控件都配了 `getScreentip` / `getSupertip` 悬浮说明，鼠标停上去能看到具体行为。

**首次务必点「自检」**：确认 `FileSystem.stat` 为「有」、元数据能读出来。若显示「无（已退回内容哈希）」，说明该版本没有 `stat`，走的是全量读取算哈希的兜底路径，能用但每次轮询都会完整读一遍文件。

## 检测到变化时的提示条

不是模态框，不会抢焦点。检测到外部修改后，右侧弹出一个任务窗格（`CreateTaskPane`），顶部是黄色提示条：

- **文档没有未保存修改** → 「刷新最新版本」/「忽略」
- **文档有未保存修改** → 「备份并刷新」/「忽略」，刷新前自动把当前内容另存为 `原名.bak-20261211-153316.docx` 放在同一目录
- **备份失败**（该版本没有 `SaveCopyAs`）→ 提示条转红，文案说明会丢弃修改，按钮变成「仍然刷新（丢弃修改）」，必须二次确认才动手
- **当前活动文档不是它了** → 提示条给出「请切回该文档后重试」，不误关别的文档

提示条与被检测的主页面之间用 `Application.PluginStorage` 通信（`rw_pending` 放待办，`rw_action` 放点击意图），主页面每 300ms 取一次意图。

### 三组件都走提示条（1.0.1 起）

| 组件 | 提示方式 |
|---|---|
| 文字（wps） | 右侧任务窗格提示条 |
| 表格（et） | 右侧任务窗格提示条 |
| 演示（wpp） | 右侧任务窗格提示条 |

关键在于 `CreateTaskPane` / `ApiEvent` **不在同一个对象上**。WPS 加载项里 `wps` 和 `wps.Application` 是两套 API 集合，实测（macOS 国际版 12.1.29182）：

| 对象 | 文字 | 表格 | 演示 |
|---|---|---|---|
| `wps.Application.CreateTaskPane` | 有 | **无** | 无 |
| `wps.CreateTaskPane` | 有 | 有 | 有 |
| `wps.Application.ApiEvent` | 有 | **无** | 无 |
| `wps.ApiEvent` | 有 | 有 | 有 |

1.0.0 只查 `wps.Application`，表格和演示拿不到，`app.CreateTaskPane is not a function`，退回模态 `confirm`。1.0.1 改成跨候选对象探测（`RW.roots` / `RW.method` / `RW.prop`），三个组件才都能创建任务窗格。

`PluginStorage` 有同样问题：主页面和 `banner.html` 必须用**完全相同的候选顺序**取到同一个实例，否则两边各写各的存储，读不到对方的值、点击无反应。`RW.storage()` 和 `banner.js` 的 `storeApi()` 是同一份顺序，改动时不能只改一边。

`DockPosition` 用 `2`（右侧停靠）。`3` 是浮动，别照着 `msoCTPDockPositionRight` 的直觉写。

任务窗格创建失败时（`paneErr` 有值，「自检」里能看到具体原因）仍会退回模态 `confirm`，不会静默失效。这条兜底分支结束处必须调 `finish()` 清状态，否则功能区标签会永远停在「待更新」——这是修过的一个真实 bug。

## 文件结构

```
manifest.xml        加载项元信息
ribbon.xml          功能区定义（检查 / 状态 / 诊断 三组）
assets/             功能区图标（SVG，跟随皮肤配色）
index.html          入口，加载 main.js
main.js             按序注入 js/ 下的脚本
banner.html         提示条页面（任务窗格）
js/banner.js        提示条渲染与按钮，只负责呈现和收集意图
js/util.js          RW 命名空间、宿主探测、alert/confirm 封装
js/snapshot.js      文件元数据读取与比对（stat 优先，哈希兜底）
js/adapter.js       文字/表格/演示三套对象模型适配（取文档、打开、关闭、光标恢复）
js/watcher.js       轮询、稳定性判断、自我保存识别、提示与重载、备份、功能区状态
js/ribbon.js        OnAddinLoad / OnAction / 图标与状态回调
build-offline.js    打离线分发包
dev.js              本地静态服务 + 写 publish.xml（仅调试用）
start.command       双击启动服务
```

## 分发给别人（离线加载项）

在线模式要对方装 Node.js 并让 `dev.js` 常驻，不适合分发。给别人用走**离线加载项**：文件直接放在本机 `jsaddons` 目录，不联网、不需要任何常驻进程。

```sh
node build-offline.js          # 产出 dist/ 与 dist/ReloadWatcher-offline-<版本>.zip
```

### 产物结构

```
dist/
├── jsaddons/
│   ├── publish.xml               离线条目
│   └── ReloadWatcher_<版本>/     加载项本体
├── install-mac.command           双击安装
├── install-linux.sh
├── install-windows.bat / .ps1
└── INSTALL.md                    给对方的说明
```

### 在线与离线的唯一差异：注册元素不同

| 模式 | 元素 | `url` 的含义 |
|---|---|---|
| 在线 | `<jspluginonline>` | `http://host:port/` |
| 离线 | `<jsplugin>` | **相对目录名**，如 `ReloadWatcher_0.1.0` |

代码本身零改动：唯一的协议耦合点是 `bannerUrl()` 用 `location.href` 拼同级 `banner.html`，离线时同样成立。

### 三平台的投放路径（来自 wpsjs 源码 + 实测）

| 平台 | 路径 |
|---|---|
| macOS 国际版 | `~/Library/Containers/com.kingsoft.wpsoffice.mac.global/Data/.kingsoft/wps/jsaddons/` |
| macOS 国内版 | `~/Library/Containers/com.kingsoft.wpsoffice.mac/Data/.kingsoft/wps/jsaddons/` |
| Windows | `%APPDATA%\kingsoft\wps\jsaddons\` |
| Linux | `~/.local/share/Kingsoft/wps/jsaddons/` |

`install.sh` 不猜，把候选目录全列出，凡是「已存在」或「上级目录已存在」的都写入。macOS 上两个容器会同时命中，这是预期行为。

### 安装脚本做的事

1. 拷贝 `ReloadWatcher_<版本>/` 到目标目录
2. **合并** `publish.xml`：只删自己同名条目，其他加载项的条目原样保留（Zotero 等第三方插件不会被冲掉）
3. 自动备份原文件为 `publish.xml.bak.<时间戳>`
4. 升级时清掉同名旧版本目录，避免 WPS 加载到过期代码
5. 修正 `authaddin.json`：清掉指向本地开发服务的在线记录、把 `path` 改到本次安装目录、开关置为 `enable: true`（见下方「`enable` 会被 WPS 改回 false」）
6. 支持 `uninstall` 撤销

### 关于首次启用（实测结论）

`jsaddons/authaddin.json` 是 WPS 的加载项授权记录，按 **name + path** 生成哈希。实测（macOS 国际版 12.1.29182）：

```json
"<hash>": { "enable": true, "isload": true, "mode": 1,
            "name": "ReloadWatcher",
            "path": ".../jsaddons/ReloadWatcher_0.1.0" }
```

`enable` 和 `isload` 都是 **WPS 自己写的**，没有人工勾选。也就是说本地目录来源的加载项（`mode: 1`）被当作正规本地加载项处理，**不像网络来源（`mode: 2`）那样需要用户确认**。

所以对方装完重启 WPS 应该直接可用。若没出现，再按 `INSTALL.md` 里的步骤去「开发工具 → WPS 加载项」手动启用。

#### 但 `enable` 会被 WPS 改回 false（1.0.1 修掉的坑）

升级到新版本目录、旧目录被 `install.sh` 删掉之后，WPS 下次启动会把那条指向不存在目录的记录**置成 `enable: false`**，而它排在 `namelist` 最前面。结果是该组件不再加载加载项：功能区没页签、完全不检测，界面上也没有任何报错。

实测发生在表格（`et`）上：`wps` / `wpp` 的记录仍是 `true`，只有 `et` 被改成 `false`。表现是「文字能用、表格死活没反应」，很容易误判成代码 bug。

1.0.1 起安装脚本每次都会扫一遍 `authaddin.json`，做三件事（改前备份为 `authaddin.json.bak.<时间戳>`）：

| 动作 | 起因 |
|---|---|
| 开关置为 `enable: true` | 升级后 WPS 可能把旧目录的记录置成 `false`，该组件完全不加载 |
| 删掉 `path` 含 `127.0.0.1` / `localhost` 的记录 | 用过 `dev.js` 调试后，WPS 会留下 `mode: 2` 的在线记录，`isload` 为 `true`。服务一停，重启 WPS 就按这条去加载一个连不上的地址，页签不出现 |
| `path` 末段改成本次安装的目录名 | 旧版本目录在升级时被删，残留路径指向不存在的目录 |

Windows 脚本同逻辑，写入时去 BOM，避免 WPS 解析失败。实测清理前三个组件各有一条 `isload: true` 的记录指着不存在的东西（`127.0.0.1:3889` 或已删除的 `ReloadWatcher_0.1.0`）。

### 「加载项已经被修改，是否继续加载？」

改过加载项文件之后，**下一次启动 WPS 会弹一次**这个确认框。点「确定」后 WPS 把新摘要写回 `authaddin.json`，**之后不再弹**（实测：连开两次，第二次就没有了）。

要点：

- 记录按 **name** 匹配，`path` 字段是首次写入的值，WPS 之后不会跟着版本目录更新。所以升级后残留的 `path` 会指向已删的旧目录，安装脚本会把它改到当前版本
- 这个校验**没有开关**。`kshell` 里查不到 `SkipAddinCheck` / `DisableAddinVerify` / `CheckAddinMd5` 之类的键
- 摘要字段是 `hex(base64(digest))` 的双层编码，无法预生成填进去
- 结论：**每次改文件，第一次启动点一次「确定」即可**，不值得为此做绕过

### 升级流程

1. 改 `package.json` 的 `version`
2. `node build-offline.js`
3. 把新的 zip 发出去，对方双击同名安装脚本即可

安装脚本按版本目录隔离，新旧版本不会互相污染。

## 已知限制

- **自己保存不会误报**：靠 `Saved` 由 false 变 true 判定，并配合 `DocumentAfterSave` 事件重置基线。若某组件这两个都不可用，保存后会多弹一次，点忽略即可。
- **未保存的新文档**不检测（没有 `FullName`）；**云文档**不检测（`FullName` 是 URL，原生已有提示）。
- 备份只在检测到外部修改、且文档为脏时才做；用户直接点「忽略」不产生任何文件。
- `ApiEvent` 的事件名按组件不同（`DocumentOpen` / `WorkbookOpen` / `PresentationOpen`），代码里三种都尝试注册，注册失败的静默跳过，核心逻辑只依赖轮询，不依赖事件。表格在 1.0.0 里整个取不到 `ApiEvent`（挂在 `wps` 而非 `wps.Application` 上），1.0.1 跨对象探测后可用。
- 表格恢复定位依赖 `ActiveSheet.Name + ActiveCell.Address`，工作表被改名或删除时定位失效，内容仍然正确。
- `SaveCopyAs` 不存在时退到 `SaveAs2`（会把文档指向副本路径，但随后立刻关闭重开原路径，结果一致）；两者都不可用时需要用户二次确认。

## 后续计划

- Windows / Linux 上未实测（脚本按 `wpsjs` 源码里的路径写，逻辑与 macOS 同构）
- 离线模式下没有自动更新：改版要重新分发安装一次
- 想长期在线更新的话，可以保留离线包做首次安装，再把 `publish.xml` 的 `url` 指向一个 HTTPS 静态站，之后换服务器文件即全员生效

## 参与开发

见 [CONTRIBUTING.md](CONTRIBUTING.md)：本地两种运行方式（在线 `dev.js` / 离线安装包）、代码结构，以及改代码时必须注意的三个陷阱 —— `wps` 与 `wps.Application` 的 API 差异、`PluginStorage` 候选顺序、`authaddin.json` 失效记录。

遇到问题请走 [Issue 模板](https://github.com/smallyear/wps-reload-watcher/issues/new/choose)，其中「状态 / 自检弹窗内容」一栏最能帮助定位。

## License

[MIT](LICENSE)

