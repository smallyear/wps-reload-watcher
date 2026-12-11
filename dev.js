#!/usr/bin/env node
// 本地开发服务器：把加载项目录通过 http 暴露给 WPS，并写入 publish.xml
// 用法：node dev.js [--open]
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const ROOT = __dirname;
const NAME = 'ReloadWatcher';
const PORTS = { wps: 3889, et: 3890, wpp: 3891 };
const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.xml': 'text/xml; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.svg': 'image/svg+xml'
};

const ACCESS_LOG = '/tmp/rw-access.log';

function logReq(port, rel, status) {
    const line = `${new Date().toISOString()}  ${port}  ${status}  ${rel}\n`;
    try { fs.appendFileSync(ACCESS_LOG, line); } catch (e) {}
}

function serve(port) {
    const server = http.createServer((req, res) => {
        let rel = decodeURIComponent((req.url || '/').split('?')[0]);
        if (rel === '/' || rel === '') rel = '/index.html';

        // WPS 校验加载项时会请求这个地址，返回 200 空内容（与 wpsjs 行为一致）
        if (rel === '/publish.xml') {
            logReq(port, rel, 200);
            res.writeHead(200, { 'Content-Type': 'text/xml' });
            res.end('');
            return;
        }

        const file = path.join(ROOT, path.normalize(rel).replace(/^(\.\.[/\\])+/, ''));
        if (!file.startsWith(ROOT)) { logReq(port, rel, 403); res.writeHead(403).end('forbidden'); return; }
        fs.readFile(file, (err, buf) => {
            if (err) { logReq(port, rel, 404); res.writeHead(404).end('not found: ' + rel); return; }
            logReq(port, rel, 200);
            res.writeHead(200, {
                'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
                'Cache-Control': 'no-store'
            });
            res.end(buf);
        });
    });
    server.on('error', (e) => {
        if (e.code === 'EADDRINUSE') {
            // 已有一个实例在跑（比如开机自启的那个）。正常退出，别让 launchd 反复重启
            console.log(`端口 ${port} 已被占用，视为已有实例在运行，退出。`);
            process.exit(0);
        }
        console.error(`端口 ${port} 启动失败：${e.message}`);
        process.exit(1);
    });
    server.listen(port, '127.0.0.1');
    return server;
}

// Mac 上存在两个容器目录，不同版本读取的路径不一样，两个都写一份
function publishXmlPaths() {
    if (process.platform === 'win32') {
        return [path.join(process.env.APPDATA, 'kingsoft', 'wps', 'jsaddons', 'publish.xml')];
    }
    if (process.platform === 'darwin') {
        const base = 'Library/Containers';
        return [
            path.join(process.env.HOME, base, 'com.kingsoft.wpsoffice.mac.global/Data/.kingsoft/wps/jsaddons/publish.xml'),
            path.join(process.env.HOME, base, 'com.kingsoft.wpsoffice.mac/Data/.kingsoft/wps/jsaddons/publish.xml')
        ];
    }
    return [path.join(process.env.HOME, '.local/share/Kingsoft/wps/jsaddons/publish.xml')];
}

function writePublish() {
    publishXmlPaths().forEach(writePublishTo);
}

function writePublishTo(p) {
    let existing = '';
    try { existing = fs.readFileSync(p, 'utf-8'); } catch (e) {}

    // 保留其它加载项的条目，只替换本加载项
    const others = [];
    const re = /<jspluginonline\b[^>]*\/>/g;
    let m;
    while ((m = re.exec(existing))) {
        if (!m[0].includes(`name="${NAME}"`)) others.push(m[0]);
    }
    const mine = Object.keys(PORTS).map(t =>
        `  <jspluginonline name="${NAME}" type="${t}" url="http://127.0.0.1:${PORTS[t]}/" debug="" enable="enable_dev" install="null"/>`
    );
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<jsplugins>\n${others.concat(mine).join('\n')}\n</jsplugins>\n`;

    fs.mkdirSync(path.dirname(p), { recursive: true });
    if (existing && !fs.existsSync(p + '.bak')) fs.writeFileSync(p + '.bak', existing, 'utf-8');
    fs.writeFileSync(p, xml, 'utf-8');
    console.log('publish.xml  →  ' + p);
}

function openWps() {
    if (process.platform === 'darwin') execFile('open', ['-a', 'wpsoffice']);
    else if (process.platform === 'win32') execFile('cmd', ['/c', 'start', '', 'wps']);
}

Object.keys(PORTS).forEach(t => serve(PORTS[t]));
console.log('加载项服务已启动（同一份代码，三种组件）：');
Object.keys(PORTS).forEach(t => console.log(`  ${t.padEnd(4)} http://127.0.0.1:${PORTS[t]}/`));
writePublish();
console.log('WPS 启动后应在功能区看到「文档更新」选项卡。Ctrl+C 结束。\n');

if (process.argv.includes('--open')) openWps();
