# 开发、打包与分发

用户向的安装与使用见 [README](../README.md)；内部实现见 [internals.md](internals.md)。

## 本地调试（在线模式）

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

打开任一文档后，功能区应出现「文档更新」选项卡。

**日常使用走离线安装（见下方），不需要任何服务。** `dev.js` 只用于改代码后的即时调试。

### macOS 的容器路径坑（实测）

`wpsjs` 自带的代码只写 `com.kingsoft.wpsoffice.mac` 这一个路径。但国际版 WPS（12.1.29182，数据目录 `wps_intl`）实际读取的是 **`.global` 容器**：

| 容器 | 内容 | 是否真实数据目录 |
|---|---|---|
| `com.kingsoft.wpsoffice.mac.global` | `office6/cfg/localconfig.data`、`office6/configs`、`wps/addons`、`wps/jsaddons`、`wps_intl/addons` | 是 |
| `com.kingsoft.wpsoffice.mac` | 只有 `wps/jsaddons`（`wpsjs` 自己 mkdir 出来的空壳） | 否 |

写错路径的表现是**服务端一条请求都收不到**，WPS 界面上也不会有任何报错。本工程的 `dev.js` 对两个路径都写，避免换机器后再踩。

另外：Mac 版 WPS 也有加载项管理入口，在**开发工具 → WPS 加载项**（`idMso=JsAddInsDialog`）。功能区没自动出现「文档更新」时，先去这里看条目在不在。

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

## 发版流程

1. 改 `package.json` 的 `version`（版本号单源，`build-offline.js` 据此生成目录名、`publish.xml` 与 zip 名）
2. `node build-offline.js`
3. 把新的 zip 发出去，对方双击同名安装脚本即可

安装脚本按版本目录隔离，新旧版本不会互相污染。`dist/` 是生成物，已被 `.gitignore` 忽略；`build-offline.js` 每次运行前会先清空它，不需要手动删。
