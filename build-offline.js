#!/usr/bin/env node
/**
 * 打离线分发包。
 *
 * 产出 dist/：
 *   jsaddons/publish.xml              离线条目（jsplugin，url 是目录名，不是 URL）
 *   jsaddons/ReloadWatcher_<ver>/     加载项本体
 *   install-mac.command               双击安装（macOS）
 *   install-linux.sh                  Linux
 *   install-windows.bat / .ps1        Windows
 *   INSTALL.md                        安装说明
 *   ReloadWatcher-offline-<ver>.zip   整个目录的压缩包
 *
 * 用法：node build-offline.js
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = __dirname;
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const NAME = pkg.name;
const VERSION = pkg.version;
const DEST_NAME = `${NAME}_${VERSION}`;

const DIST = path.join(ROOT, 'dist');
const DIST_ADDONS = path.join(DIST, 'jsaddons');
const DIST_BODY = path.join(DIST_ADDONS, DEST_NAME);

// 只拷贝运行必需的文件，避免把 dev.js / testdata / node_modules 带进分发包
const FILES = ['index.html', 'main.js', 'banner.html', 'manifest.xml', 'ribbon.xml'];
const DIRS = ['js', 'assets'];

function rmrf(p) {
    if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
}

function copyRecursive(src, dst) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
        const s = path.join(src, entry.name);
        const d = path.join(dst, entry.name);
        if (entry.isDirectory()) copyRecursive(s, d);
        else if (entry.isFile()) fs.copyFileSync(s, d);
    }
}

// ---------- 1. 清理 ----------
rmrf(DIST);
fs.mkdirSync(DIST_BODY, { recursive: true });

// ---------- 2. 拷贝本体 ----------
for (const f of FILES) {
    const src = path.join(ROOT, f);
    if (!fs.existsSync(src)) {
        console.error(`缺少文件：${f}`);
        process.exit(1);
    }
    fs.copyFileSync(src, path.join(DIST_BODY, f));
}
for (const d of DIRS) {
    const src = path.join(ROOT, d);
    if (!fs.existsSync(src)) {
        console.error(`缺少目录：${d}`);
        process.exit(1);
    }
    copyRecursive(src, path.join(DIST_BODY, d));
}

// ---------- 3. 生成 publish.xml ----------
// 关键差异：在线用 jspluginonline + http URL，离线用 jsplugin + 相对目录名
const types = ['wps', 'et', 'wpp'];
const entries = types
    .map(t => `  <jsplugin name="${NAME}" type="${t}" url="${DEST_NAME}" version="${VERSION}" enable="enable_dev" install="null" customDomain=""/>`)
    .join('\n');
const publishXml = `<?xml version="1.0" encoding="UTF-8"?>\n<jsplugins>\n${entries}\n</jsplugins>\n`;
fs.writeFileSync(path.join(DIST_ADDONS, 'publish.xml'), publishXml, 'utf8');

// ---------- 4. 安装脚本 ----------
const INSTALL = path.join(ROOT, 'install');
const scripts = [
    ['install.sh', 'install-mac.command', true],
    ['install.sh', 'install-linux.sh', true],
    ['install-windows.bat', 'install-windows.bat', false],
    ['install-windows.ps1', 'install-windows.ps1', false],
];
for (const [from, to, exec] of scripts) {
    const src = path.join(INSTALL, from);
    const dst = path.join(DIST, to);
    fs.copyFileSync(src, dst);
    if (exec) fs.chmodSync(dst, 0o755);
}

// ---------- 5. 安装说明 ----------
const readme = `# ReloadWatcher ${VERSION} 安装说明

WPS 加载项：当打开着的文档被其他程序（脚本、云同步、另一个编辑器）改写时，
提示并重新载入最新内容。支持文字、表格、演示三个组件。

## 装之前

- 装的时候 WPS 最好处于**关闭**状态（装完必须重启 WPS 才会加载）
- 这是离线加载项，不联网、不需要 Node.js
- 开发与验证环境是 macOS + WPS 12.1.29182（国际版）；Windows / Linux 按同一套路径规则实现，但未实测

## macOS

双击 \`install-mac.command\`。

如果系统提示"无法打开，因为来自身份不明的开发者"：
右键点击该文件 → 选择"打开" → 在弹窗里再点"打开"。

或者在终端里执行：

\`\`\`sh
cd <解压后的目录>
xattr -d com.apple.quarantine install-mac.command
./install-mac.command
\`\`\`

## Windows

双击 \`install-windows.bat\`。

## Linux

\`\`\`sh
cd <解压后的目录>
chmod +x install-linux.sh
./install-linux.sh
\`\`\`

## 装完没看到页签

按顺序排查：

1. **WPS 必须完全退出**。关窗口不算，要退到进程结束（macOS 用 Cmd+Q，Windows 用托盘退出）。
2. 打开 **开发工具 → WPS 加载项**，看列表里有没有 \`ReloadWatcher\`。有的话手动启用 / 勾选。
3. **只有某一个组件没页签**（比如文字有、表格没有）：WPS 按组件分别记开关，
   存在 \`authaddin.json\` 里。旧版本目录被删后残留的条目可能被标成禁用，
   那个组件就永远不加载。安装脚本每次都会把本加载项的记录改成启用；
   若仍不生效，重跑一次安装脚本，或去开发工具里手动勾选。
4. 还没有的话，到 https://github.com/smallyear/wps-reload-watcher/issues 提一个 Issue，
   附上这个文件的完整内容：
   - macOS \`~/Library/Containers/com.kingsoft.wpsoffice.mac.global/Data/.kingsoft/wps/jsaddons/publish.xml\`
   - Windows \`%APPDATA%\\kingsoft\\wps\\jsaddons\\publish.xml\`
   - Linux \`~/.local/share/Kingsoft/wps/jsaddons/publish.xml\`

## 卸载

- macOS：双击无法传参数，在终端执行 \`./install-mac.command uninstall\`
- Windows：\`install-windows.bat /uninstall\`
- Linux：\`./install-linux.sh uninstall\`

卸载后重启 WPS，页签消失。

## 你机器上装了什么

脚本会往 WPS 的 \`jsaddons\` 目录里放两样东西：

\`\`\`
jsaddons/
├── publish.xml                  ← 只追加/替换本插件条目，不改动其他加载项
└── ReloadWatcher_${VERSION}/          ← 插件本体
\`\`\`

原 \`publish.xml\` 会自动备份为 \`publish.xml.bak.<时间戳>\`。
`;
// 文件名用 ASCII，避免 Windows 解压时中文名乱码
fs.writeFileSync(path.join(DIST, 'INSTALL.md'), readme, 'utf8');

// ---------- 6. 打包 ----------
// 套一层同名目录再压，这样对方解压出来是一个干净的文件夹，而不是一堆散文件
const zipName = `${NAME}-offline-${VERSION}.zip`;
const zipPath = path.join(DIST, zipName);
const stageRoot = path.join(ROOT, '.pack-tmp');
const stageDir = path.join(stageRoot, `${NAME}-offline-${VERSION}`);
rmrf(zipPath);
rmrf(stageRoot);
fs.mkdirSync(stageDir, { recursive: true });
for (const e of fs.readdirSync(DIST)) {
    if (e === zipName) continue;
    const s = path.join(DIST, e);
    const d = path.join(stageDir, e);
    if (fs.statSync(s).isDirectory()) copyRecursive(s, d);
    else fs.copyFileSync(s, d);
}

try {
    execFileSync('zip', ['-rq', zipPath, `${NAME}-offline-${VERSION}`], { cwd: stageRoot });
} catch (e) {
    console.warn('打包失败（zip 不可用），dist 目录仍然可用：' + e.message);
} finally {
    rmrf(stageRoot);
}

// ---------- 7. 输出 ----------
const walk = (dir, prefix = '') => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        console.log(prefix + e.name + (e.isDirectory() ? '/' : ''));
        if (e.isDirectory()) walk(p, prefix + '  ');
    }
};
console.log(`\n${NAME} ${VERSION} 离线包已生成：${DIST}\n`);
walk(DIST);
console.log(`\n分发给别人的就是：${path.join(DIST, zipName)}`);
