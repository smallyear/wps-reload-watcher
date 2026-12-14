# ReloadWatcher

WPS 加载项：检测已打开的文档在磁盘上被外部程序修改，提示后重新载入。

WPS 原生只在**在线协作文档**被他人修改时给「是否刷新」提示，本地 docx/xlsx/pptx 被外部覆盖时没有感知。这个加载项补的就是这块。支持文字（wps）/ 表格（et）/ 演示（wpp）三个组件。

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

> **Windows / Linux 的安装脚本尚未在真机验证。** 目前只有 macOS 走过完整流程；`install-windows.ps1` 的括号与引号做过静态检查，但从未真正执行过，`install.sh` 在 Linux 上同样未实测。这两个平台的脚本按 `wpsjs` 源码里的路径与逻辑编写，与 macOS 同构，但请把首次安装当作未验证路径对待：装完先确认功能区出现「文档更新」，没有的话到「开发工具 → WPS 加载项」看条目是否存在，仍不通请提 [Issue](https://github.com/smallyear/wps-reload-watcher/issues/new/choose) 并附上 `jsaddons` 目录下的 `publish.xml`。

## 用

### 功能区

![功能区](assets/ribbon.png)

「文档更新」页签下四个控件：

| 控件 | 说明 |
|---|---|
| 立即检查 | 忽略「已忽略版本」限制，强制检查一次 |
| 自动检查 | 开关按钮：按下 = 每 2 秒轮询，弹起 = 已暂停，只保留手动检查 |
| 状态 | 监测中（绿勾）/ 待更新（橙叹号）/ 已暂停 / 不适用。**点击看详情**：组件、当前文档、轮询间隔、最近检查时间、待确认文件 |
| 自检 | 输出完整诊断：`FileSystem.stat` 是否可用、元数据读数、事件注册、提示条连接状态、备份能力 |

首次装完建议点一次「自检」：`FileSystem.stat` 应为「有」。若显示「无（已退回内容哈希）」，说明该 WPS 版本没有 `stat`，走的是全量读取兜底路径——能用，但每次轮询都会完整读一遍文件。

### 提示条

![提示条](assets/banner.png)

检测到外部修改后，右侧弹出任务窗格（不是模态框，不抢焦点）：

- **文档没有未保存修改** → 「刷新最新版本」/「忽略」
- **文档有未保存修改** → 「备份并刷新」/「忽略」，刷新前自动把当前内容另存为 `原名.bak-20261211-153316.docx` 放在同一目录
- **备份失败**（该版本没有 `SaveCopyAs`）→ 提示条转红，按钮变成「仍然刷新（丢弃修改）」，必须二次确认
- **当前活动文档已不是它** → 提示「请切回该文档后重试」，不会误关别的文档

刷新靠关闭再打开实现（WPS 没有重新载入本地文件的 API），代价是撤销栈清空、缩放与滚动位置不保留。同一版本点过「忽略」后不再重复打扰。

## 已知限制

- **未保存的新文档**不检测（没有 `FullName`）；**云文档**不检测（`FullName` 是 URL，原生已有提示）。
- 备份只在「检测到外部修改且文档有未保存修改」时做；直接点「忽略」不产生任何文件。
- 表格的定位恢复依赖工作表名与单元格地址，工作表被改名或删除时定位失效，内容仍然正确。
- 个别 WPS 版本没有 `SaveCopyAs` / 事件接口，退化为哈希比对与纯轮询，功能可用但有上述代价。
- Windows / Linux 未真机验证，见上文「装」一节的说明。
- 离线模式没有自动更新：改版要重新分发安装一次。

## 参与开发

| 文档 | 内容 |
|---|---|
| [docs/install-dev.md](docs/install-dev.md) | 本地 `dev.js` 调试、macOS 容器路径坑、离线打包与分发、`authaddin.json` 与升级流程 |
| [docs/internals.md](docs/internals.md) | 检测与稳定性判定、三组件 API 差异、提示条通信、窗格失效重建 |
| [CONTRIBUTING.md](CONTRIBUTING.md) | 改代码前必读的三个陷阱 |
| [CHANGELOG.md](CHANGELOG.md) | 版本演进 |

遇到问题请走 [Issue 模板](https://github.com/smallyear/wps-reload-watcher/issues/new/choose)，其中「状态 / 自检弹窗内容」一栏最能帮助定位。

## License

[MIT](LICENSE)
