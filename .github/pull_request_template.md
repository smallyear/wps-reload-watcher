## 改了什么

<!-- 一两句话说明动机，而不只是「修复了 bug」 -->

## 影响范围

- [ ] 仅文档 / 注释
- [ ] `js/` 下的逻辑
- [ ] 安装脚本（`install/install.sh`、`install/install-windows.ps1`、`install/install-windows.bat`）
- [ ] 构建脚本（`build-offline.js`）、`dev.js`
- [ ] 功能区配置（`ribbon.xml`、`manifest.xml`）

## 验证

- [ ] 所有 js 文件 `node --check` 通过
- [ ] 实测了受影响的组件（文字 / 表格 / 演示），说明实测了哪几个
- [ ] 若动了 `js/util.js` 的 `RW.roots()` / `RW.storage()`：三个组件都实测过

## 没验证的部分

<!-- 例如「Windows 安装脚本本机无 PowerShell，未执行」这种，写出来比不写更有用 -->
