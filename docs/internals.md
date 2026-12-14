# 内部实现

给要改代码的人看的。用户向的安装与使用见 [README](../README.md)。

## 检测原理

1. 轮询取当前文档 `FullName` 的 `size + mtime`（`FileSystem.stat`），每 2 秒一次；
2. 检测到变化后等 600ms 让写入落盘，再比对一次，避免读到写了一半的文件；
3. 右侧滑出提示条，用户点「刷新最新版本」后 `Close(wdDoNotSaveChanges)` → `Documents.Open(path)`，并恢复光标位置；
4. 用户拒绝的版本记下来，同一 `size:mtime` 不再重复打扰。

WPS 没有「从磁盘重新载入本地文件」的 API（`Document.Reload` 只对超链接缓冲文档有效），所以刷新只能靠关闭再打开。代价：撤销栈清空、缩放/滚动位置不保留。

`FileSystem.stat` 不可用时退回全量读取算 djb2 哈希（`js/snapshot.js`），能用，但每次轮询都会完整读一遍文件。

## 自我保存识别

自己保存不该触发提示。判定方式是 `Saved` 由「有改动」变「已保存」且文件同时变化，配合 `DocumentAfterSave` 事件重置基线。若某组件这两者都不可用，保存后会多弹一次，点忽略即可。

### `Saved` 的返回类型三组件不一致（1.0.4 修掉的坑）

文字 / 表格返回布尔，**演示组件返回 msoTriState 数字**：`-1` 已保存、`0` 有改动（「自检」里的 `未保存标记` 行能直接看到）。1.0.3 及之前全程按 `doc.Saved === false` 判断，`-1 === false` 恒为假，于是演示组件上三件事同时失效：

- 提示条永远是橙色，不提示「有未保存修改」
- 刷新前不备份——用户以为安全，实际直接丢弃修改
- WPS 自动保存被当成外部修改，多弹一次提示

1.0.4 起统一走 `isDirty(doc)`：`v === false || v === 0`。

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

## 提示条：任务窗格 + PluginStorage

检测到外部修改后 `CreateTaskPane(banner.html)` 创建右侧任务窗格，`DockPosition = 2`（右侧停靠。`3` 是浮动，别照着 `msoCTPDockPositionRight` 的直觉写）。

窗格与被检测的主页面之间用 `Application.PluginStorage` 通信：`rw_pending` 放待办、`rw_action` 放点击意图，主页面每 300ms 取一次意图。两边必须用**完全相同的候选顺序**取到同一个实例，否则各写各的存储，读不到对方的值、点击无反应。`RW.storage()`（`js/util.js`）和 `banner.js` 用的是同一份顺序，改动时不能只改一边。

窗格创建失败时（`paneErr` 有值，「自检」里能看到具体原因）退回模态 `confirm`，不会静默失效。这条兜底分支结束处必须调 `finish()` 清状态，否则功能区标签会永远停在「待更新」——这是修过的一个真实 bug。

### 三组件的 API 集合不一致

`CreateTaskPane` / `ApiEvent` **不在同一个对象上**。WPS 加载项里 `wps` 和 `wps.Application` 是两套 API 集合，实测（macOS 国际版 12.1.29182）：

| 对象 | 文字 | 表格 | 演示 |
|---|---|---|---|
| `wps.Application.CreateTaskPane` | 有 | **无** | 无 |
| `wps.CreateTaskPane` | 有 | 有 | 有 |
| `wps.Application.ApiEvent` | 有 | **无** | 无 |
| `wps.ApiEvent` | 有 | 有 | 有 |

1.0.0 只查 `wps.Application`，表格和演示拿不到，`app.CreateTaskPane is not a function`，退回模态 `confirm`。1.0.1 改成跨候选对象探测（`RW.roots` / `RW.method` / `RW.prop`），三个组件才都能创建任务窗格。

### 窗格 id 会失效（1.0.2 修掉的坑）

`paneId` 是缓存值，宿主在特定情况下会把它绑在已失效的文档窗口上：此时给窗格对象赋 `Visible = true` **静默无效**，回读仍是 `false`。

复现条件：WPS 长时间不退出（实测连续运行 3 天），期间测试点过「刷新最新版本」，`finish()` 把窗格置为隐藏；之后新的外部修改到来，功能区状态能正常变「待更新」，但右侧永远不弹条，界面上没有任何报错，看起来就像加载项坏了。用户侧唯一解法是彻底退出 WPS。

1.0.2 起 `taskPane()` 在 show 分支赋值后回读校验，仍是 `false` 就丢弃旧 id、重新 `CreateTaskPane`；同时新建时若窗格没有有效宽度，补默认 `320`（只补空值，不覆盖用户拖动过的宽度）。

### ApiEvent 的事件名按组件不同

`DocumentOpen` / `WorkbookOpen` / `PresentationOpen`，代码里三种都尝试注册，注册失败的静默跳过。核心逻辑只依赖轮询，不依赖事件。表格在 1.0.0 里整个取不到 `ApiEvent`（挂在 `wps` 而非 `wps.Application` 上），1.0.1 跨对象探测后可用。

## 重载与备份

刷新只能关闭再打开，两个实测坑都在这里：

- **重开要重试。** 演示组件关闭是异步的，紧接的 `Presentations.Open` 会撞上还没释放的文件句柄，表现为「文件直接关掉、弹一句重新打开失败」，文稿凭空消失。`reopen()` 以 400ms 间隔重试 3 次再报错。文字 / 表格关闭是同步的，共用这段代码无副作用。
- **备份链按组件能力递降。** 有未保存修改时先另存副本再关闭重开：`SaveCopyAs` → `SaveAs2` → `SaveAs`，每级先不带格式号、再带格式号（`wpp: 24` / `wps: 12` / `et: 51`）。演示组件上 `SaveCopyAs` 方法存在但只传路径会抛异常，`SaveAs2` 根本不存在，实际生效的是 `SaveAs`——它会把当前文稿指向 `.bak` 路径，随后照常关闭并重开原文件，结果与另存副本一致。
- 全部失败时提示条转红「仍然刷新（丢弃修改）」，要用户二次确认，不会静默丢数据。

### 文字组件无法备份（macOS 实测）

WPS 文字的 `SaveCopyAs` / `SaveAs2` / `SaveAs` 三个方法**都存在且调用不报错，但什么都不做**：文档路径不变、磁盘上不产生文件（1.0.4 实测，六种参数组合逐一验证）。在同一台机器上演示组件的 `SaveAs` 是可用的，所以这不是调用方式问题，是组件的实现差异。

退路是绕开另存、自己搬文件：磁盘版本 → `.ext`；`doc.Save()` 把未保存内容写盘；复制成 `.bak`；再把 `.ext` 写回原文件。但这一步在 macOS 上也走不通——`FileSystem.writeAsBinaryString` 同样是「调用成功、文件不出现」（`FileSystem` 只暴露 `stat` / `readAsBinaryString` / `writeAsBinaryString`，没有 `copy`、`remove`、`exists`、`mkdir`、`getTempPath`），基本可以判定为 App Sandbox 拒绝写入、错误被宿主吞掉。

因此退路执行前先写一个 `.rwprobe` 探针，**以文件是否真的出现为准**（不是以有没有抛异常为准），探针失败就直接放弃，绝不进入 `doc.Save()` 覆盖原文件那一步。macOS 上等于不触发，Windows 等未受限平台上有机会走通，但尚未验证。

用户可见的结果：文字组件有未保存修改时，提示条转红，只能二选一——丢弃修改刷新，或忽略。这是当前版本的确定行为，已写入 README 已知限制。

## 功能区图标与状态

图标是 SVG，放在 `assets/`，路径相对加载项根目录，由 `getImage="OnGetImage"` / `getImage="OnGetStateImage"` 回调返回。基础图形用 WPS 的皮肤 class（`.skinbaseLight` 灰 / `.skinthemeDark` 蓝）而不是写死颜色，这样切换深色主题时不会消失；只有状态色（绿 `#2e9e5b`、橙 `#d9822b`、灰 `#6b7280`）是固定值，因为它们承载语义。

状态按钮的标签只显示**类别**、不带时间，避免每轮轮询都重绘功能区；类别变化时才 `InvalidateControl('btnStatus')`。所有控件都配了 `getScreentip` / `getSupertip` 悬浮说明。

## 组件差异带来的技术限制

- 表格恢复定位依赖 `ActiveSheet.Name + ActiveCell.Address`，工作表被改名或删除时定位失效，内容仍然正确。
- 备份与重开的降级路径见上一节「重载与备份」。
