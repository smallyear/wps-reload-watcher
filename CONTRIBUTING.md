# 参与开发

## 环境

- WPS（macOS 已实测 12.1.29182 国际版；Windows / Linux 未实测）
- Node.js 14.14+（`build-offline.js` 用了 `fs.rmSync`），仅用于本地调试服务和打离线包，加载项本身零依赖
- 不需要安装 `wpsjs`：`manifest.xml` 与 `ribbon.xml` 都是手写的

## 两种运行方式

**在线模式（改代码即时生效）**

```sh
node dev.js            # 监听 127.0.0.1:3889，三个组件共用
```

启动时会把 `publish.xml` 改成在线条目，并把原内容记在内存里；`Ctrl+C` 退出时自动还原。所以中途退出不会把离线安装弄坏。

改完代码刷新文档即可，不用重启 WPS。

**离线模式（验证最终分发包）**

```sh
node build-offline.js                     # 产出 dist/ 与 zip
cd dist && sh install-mac.command -y      # 装到本机
```

离线模式必须完全退出 WPS 再打开才生效。改过加载项文件后，下次启动会弹一次「加载项已被修改」，点确定即可（无开关，见 [docs/install-dev.md](docs/install-dev.md)）。

两种模式会互相覆盖 `publish.xml`。测完在线模式要回到离线，重跑一次安装脚本。

## 代码结构

| 文件 | 职责 |
|---|---|
| `js/util.js` | 命名空间 `RW`、宿主探测、跨根对象的能力探测 |
| `js/snapshot.js` | 读取文件 `size` + `mtime`，比对是否变化（哈希兜底） |
| `js/adapter.js` | 三个组件的差异封装：取当前文档、打开、关闭 |
| `js/watcher.js` | 轮询、稳定性判定、提示、重载、备份 |
| `js/ribbon.js` | 功能区回调（`OnAddinLoad` / `OnAction` / 图标） |
| `js/banner.js` | 右侧提示条页面，与主页面通过 `PluginStorage` 通信 |
| `banner.html` | 提示条 DOM（先加载 `util.js` 再加载 `banner.js`） |

## 三个必须知道的陷阱

这三处都是实测踩出来的，改动时容易重新引入：

1. **`wps` 和 `wps.Application` 不是同一套 API。** 文字的 `Application` 上有 `CreateTaskPane` / `ApiEvent` / `PluginStorage`，表格和演示只有 `wps` 本体上有。所以取值必须走 `RW.method()` / `RW.prop()` / `RW.storage()`，跨候选对象探测，不要直接用 `RW.app().xxx`。

2. **提示条页面与主页面必须用同一顺序取 `PluginStorage`。** 顺序不一致会拿到两个不同实例，表现为提示条能弹出但点按钮没反应。两边都调 `RW.storage()` 就没这个问题。

3. **`authaddin.json` 里 WPS 写的记录会失效。** 升级后残留的 `path` 指向已删的旧目录，或者留着 `mode: 2` 指向 `127.0.0.1` 的开发服务记录，该组件就不加载（页签不出现、完全不检测）。安装脚本每次会自动修正，改脚本时别把这段删了。

## 提交前

```sh
for f in js/*.js dev.js build-offline.js; do node --check "$f"; done
sh -n install/install.sh
```

改动涉及 `js/` 的话，三个组件都要实测一遍 —— 文字能跑不代表表格能跑，这是本项目最容易踩的地方。
