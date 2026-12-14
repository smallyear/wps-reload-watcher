(function () {
    var POLL_MS = 2000;        // 轮询间隔
    var ACTION_MS = 300;       // 提示条点击后的响应间隔
    var STABLE_DELAY = 600;    // 检测到变化后等文件写稳定再提示

    var SNAP = {};        // path -> {size, mtime, hash}
    var LAST_SAVED = {};  // path -> 上一轮 doc.Saved
    var DISMISSED = {};   // path -> 用户忽略过的版本 key
    var PENDING = {};     // path -> 稳定性重试定时器
    var timer = null;
    var actTimer = null;
    var started = false;

    var paneId = null;    // 任务窗格 id，懒创建后复用
    var paneErr = '';     // 任务窗格创建失败原因，诊断用
    var pendingId = 0;    // 每次提示递增，用于让提示条识别「新的一次」

    var ribbonUI = null;  // 功能区对象，用于刷新按钮状态与状态文字
    var pendingPath = ''; // 当前待确认的文档路径，供状态文字使用
    var lastCheckAt = 0;  // 最近一次成功比对的时间戳
    var lastActionTrace = '无';  // 最近一次提示条点击，诊断用

    function refreshRibbon() {
        if (!ribbonUI) return;
        try {
            ribbonUI.InvalidateControl('btnStatus');
            ribbonUI.InvalidateControl('btnToggle');
        } catch (e) {}
        // 个别宿主上 InvalidateControl 不触发标签重绘，兜底整页重绘一次（只在状态变化时调，不频繁）
        try { ribbonUI.Invalidate(); } catch (e) {}
    }

    // 轮询里顺带盯一下状态类别，和上次渲染的不一样就重绘。
    // 用来兜住「重载后标签没及时刷新」这类宿主差异，代价只是一次字符串比较。
    var lastShownState = '';
    function stateWatch() {
        var k = RW.stateKey();
        if (k === lastShownState) return;
        lastShownState = k;
        refreshRibbon();
    }

    function storage(k, d) {
        try {
            var ps = RW.storage();
            var v = ps ? ps.getItem(k) : undefined;
            return (v === undefined || v === null) ? d : v;
        } catch (e) { return d; }
    }
    function store(k, v) {
        try { var ps = RW.storage(); if (ps) ps.setItem(k, v); } catch (e) {}
    }
    function enabled() { return storage('rw_enabled', true) !== false; }

    // 云文档 / 未保存文档不检测
    function localPath(doc) {
        var p = doc && doc.FullName;
        if (!p || typeof p !== 'string') return '';
        if (/^(https?|ftp|kss|wps|kdocs):/i.test(p)) return '';
        return p;
    }

    function refreshBaseline(doc) {
        var p = localPath(doc);
        if (!p) return;
        var s = RW.statOf(p);
        if (s) {
            SNAP[p] = s;
            LAST_SAVED[p] = doc.Saved !== false;
        }
    }

    // ── 提示条：任务窗格 + PluginStorage 通信 ─────────────────

    function bannerUrl() {
        return String(location.href).replace(/[^/]*$/, '') + 'banner.html';
    }

    function taskPane(show) {
        var get = RW.method('GetTaskPane');
        if (paneId && get) {
            try {
                var tp = get(paneId);
                if (tp) {
                    tp.Visible = !!show;
                    // 宿主有时会把窗格绑在已失效的文档窗口上，此时 Visible 赋值不生效：
                    // 要求显示却仍是隐藏，就弃用这个 id，落到下面重建一个。
                    if (!show || tp.Visible !== false) return tp;
                }
            } catch (e) {}
            paneId = null;
        }

        if (!show) return null;

        var create = RW.method('CreateTaskPane');
        if (!create) { paneErr = '当前组件没有 CreateTaskPane'; return null; }

        try {
            var p = create(bannerUrl());
            if (!p) { paneErr = 'CreateTaskPane 返回空（URL 可能未通过安全检查）'; return null; }
            if (p.ID === undefined || p.ID === null) {
                paneErr = '返回对象无 ID：' + Object.keys(p).join(',');
                return null;
            }
            paneId = p.ID;
            paneErr = '';
            try { p.DockPosition = 2; } catch (e) {}   // 2 = msoCTPDockPositionRight
            // 个别宿主新建窗格宽度为 0，停靠后看不见；只在没有有效宽度时补默认值
            try { if (!(p.Width > 0)) p.Width = 320; } catch (e) {}
            p.Visible = true;
            return p;
        } catch (e) {
            paneErr = (e && e.message) || String(e);
            RW.log('任务窗格不可用', paneErr);
            return null;
        }
    }

    function readStore(k) {
        try {
            var ps = RW.storage();
            if (!ps) return null;
            var v = ps.getItem(k);
            if (typeof v !== 'string' || !v) return null;
            return JSON.parse(v);
        } catch (e) { return null; }
    }

    function showPending(data) {
        pendingId += 1;
        data.id = pendingId;
        pendingPath = data.p || '';
        store('rw_pending', JSON.stringify(data));
        store('rw_action', '');
        refreshRibbon();
        if (taskPane(true)) return true;

        // 任务窗格拿不到，退回模态确认（保底，不常用）
        return false;
    }

    function finish() {
        pendingPath = '';
        store('rw_pending', '');
        taskPane(false);
        refreshRibbon();
    }

    function promptReload(doc, p, snap) {
        var dirty = doc.Saved === false;
        var shown = showPending({
            p: p,
            name: doc.Name || p,
            dirty: dirty,
            key: RW.snapKey(snap),
            note: ''
        });
        SNAP[p] = snap;   // 同一版本不再重复提示

        if (!shown) {
            var msg = '「' + doc.Name + '」已在磁盘上被修改。\n\n'
                + (dirty ? '注意：当前文档有未保存的修改，重新载入会丢弃这些修改。\n\n' : '')
                + '是否重新载入最新版本？';
            if (RW.ask(msg)) {
                var bak = dirty ? backupCopy(doc, p) : null;
                doReload(doc, p);
                if (bak) RW.log('已备份到', bak);
            } else {
                DISMISSED[p] = RW.snapKey(snap);
            }
            finish();   // 兜底路径也要清状态，否则标签永远停在「待更新」
        }
    }

    // ── 未保存修改的备份 ──────────────────────────────────────

    function stamp() {
        var d = new Date();
        var z = function (n) { return (n < 10 ? '0' : '') + n; };
        return d.getFullYear() + z(d.getMonth() + 1) + z(d.getDate())
            + '-' + z(d.getHours()) + z(d.getMinutes()) + z(d.getSeconds());
    }

    // 返回备份路径；失败返回 null
    function backupCopy(doc, p) {
        var dot = p.lastIndexOf('.');
        var stem = dot > 0 ? p.slice(0, dot) : p;
        var ext = dot > 0 ? p.slice(dot) : '';
        var bak = stem + '.bak-' + stamp() + ext;

        var names = ['SaveCopyAs', 'SaveAs2'];
        for (var i = 0; i < names.length; i++) {
            try {
                if (typeof doc[names[i]] !== 'function') continue;
                doc[names[i]](bak);
                if (RW.statOf(bak)) return bak;      // 确认文件真的落盘
            } catch (e) {
                RW.log('备份失败 ' + names[i], e && e.message);
            }
        }
        return null;
    }

    // ── 重载 ─────────────────────────────────────────────────

    function doReload(doc, p) {
        var pos = null;
        try { pos = RW.adapter.pos(doc); } catch (e) {}
        delete SNAP[p];
        delete DISMISSED[p];

        try {
            RW.adapter.close(doc);
        } catch (e) {
            RW.say('关闭文档失败：' + (e && e.message || e));
            return;
        }

        var nd = null;
        try {
            nd = RW.adapter.open(p);
        } catch (e) {
            RW.say('重新打开失败，请手动打开：\n' + p + '\n\n' + (e && e.message || e));
            return;
        }

        try { RW.adapter.restore(nd, pos); } catch (e) {}
        try { if (nd && nd.Activate) nd.Activate(); } catch (e) {}
        refreshBaseline(nd || doc);
        RW.log('已重新载入', p);
        // 演示文稿重开较慢，稍后再刷一次功能区，避免标签停在「待更新」
        setTimeout(function () { refreshRibbon(); }, 800);
    }

    // ── 处理提示条上的点击 ───────────────────────────────────

    function runAction(a) {
        if (!a || !a.act) return;
        var pend = readStore('rw_pending');
        if (!pend || a.id !== pend.id) return;   // 过期的点击，忽略

        var doc = null;
        try { doc = RW.adapter.active(); } catch (e) {}

        if (a.act === 'ignore') {
            DISMISSED[a.p] = a.key;
            var s = RW.statOf(a.p);
            if (s) SNAP[a.p] = s;
            finish();
            return;
        }

        if (!doc || localPath(doc) !== a.p) {
            showPending({
                p: a.p, name: a.name || a.p, dirty: !!(pend && pend.dirty), key: a.key,
                note: '当前活动文档不是这个文件，请切回该文档后重试。'
            });
            return;
        }

        if (a.act === 'reload' && doc.Saved === false) {
            var bak = backupCopy(doc, a.p);
            if (!bak) {
                showPending({
                    p: a.p, name: doc.Name || a.p, dirty: true, key: a.key,
                    note: '备份失败：该版本不支持另存副本，刷新会丢弃未保存的修改。'
                });
                return;   // 等用户二次确认
            }
            RW.log('已备份到', bak);
        }

        doReload(doc, a.p);
        finish();
    }

    function pollAction() {
        var a = readStore('rw_action');
        if (!a) return;
        store('rw_action', '');
        lastActionTrace = (a.act || '?') + ' @' + hhmmss(Date.now());
        try { runAction(a); } catch (e) { RW.log('执行点击异常', e && e.message); }
    }

    // ── 文件变化检测 ─────────────────────────────────────────

    function schedulePrompt(doc, p, detected, attempt) {
        if (PENDING[p]) clearTimeout(PENDING[p]);
        PENDING[p] = setTimeout(function () {
            PENDING[p] = null;
            var now = RW.statOf(p);
            if (!now) return;
            if (!RW.sameSnap(detected, now) && attempt < 5) {
                schedulePrompt(doc, p, now, attempt + 1);   // 还在写，继续等
                return;
            }
            promptReload(doc, p, now);
        }, STABLE_DELAY);
    }

    function checkActive(force) {
        if (!enabled() && !force) return;

        var doc = null;
        try { doc = RW.adapter.active(); } catch (e) { return; }
        if (!doc) return;

        var p = localPath(doc);
        if (!p) return;

        var cur = RW.statOf(p);
        if (!cur) return;
        lastCheckAt = Date.now();

        var prev = SNAP[p];
        var savedNow = doc.Saved !== false;

        if (!prev) {
            SNAP[p] = cur;
            LAST_SAVED[p] = savedNow;
            return;
        }

        var changed = !RW.sameSnap(prev, cur);
        // Saved 由 false 变 true 且文件变了 → 是 WPS 自己保存，不算外部修改
        var selfSave = changed && savedNow && LAST_SAVED[p] === false;
        LAST_SAVED[p] = savedNow;
        if (!changed) return;
        if (selfSave) {
            SNAP[p] = cur;
            return;
        }

        if (!force && DISMISSED[p] === RW.snapKey(cur)) {
            SNAP[p] = cur;
            return;
        }

        schedulePrompt(doc, p, cur, 0);
    }

    function listen(ev, names, fn) {
        for (var i = 0; i < names.length; i++) {
            try {
                ev.AddApiEventListener(names[i], fn);
                RW.log('事件已注册', names[i]);
            } catch (e) {}
        }
    }

    RW.start = function () {
        if (started) return;
        started = true;

        var ev = null;
        try { ev = RW.prop('ApiEvent'); } catch (e) {}
        if (ev) {
            listen(ev, ['DocumentOpen', 'WorkbookOpen', 'PresentationOpen'], function (d) { refreshBaseline(d); });
            listen(ev, ['DocumentAfterSave', 'WorkbookAfterSave', 'PresentationAfterSave'], function (d) { refreshBaseline(d); });
            listen(ev, ['WindowActivate'], function () {
                setTimeout(function () { try { checkActive(false); } catch (e) {} }, 300);
            });
        } else {
            RW.log('ApiEvent 不可用，仅使用轮询');
        }

        timer = setInterval(function () {
            try { checkActive(false); } catch (e) { RW.log('轮询异常', e && e.message); }
            try { stateWatch(); } catch (e) {}
        }, POLL_MS);

        actTimer = setInterval(function () {
            try { pollAction(); } catch (e) {}
        }, ACTION_MS);

        // 加载完成后取一次基线
        setTimeout(function () {
            try { refreshBaseline(RW.adapter.active()); } catch (e) {}
        }, 800);

        RW.log('已启动，间隔 ' + POLL_MS + 'ms');
    };

    RW.checkNow = function () { checkActive(true); };

    RW.toggle = function () {
        var v = !enabled();
        store('rw_enabled', v);
        if (v) setTimeout(function () { checkActive(false); }, 100);
        return v;
    };

    RW.isEnabled = enabled;

    RW.attachRibbon = function (ui) {
        ribbonUI = ui;
        refreshRibbon();
    };

    RW.refreshRibbon = refreshRibbon;

    // ── 功能区「状态」按钮 ────────────────────────────────────
    // 返回 ok | warn | off | na，对应四张图标。只在类别变化时刷新，
    // 不把时间塞进标签里，避免每 2 秒重绘一次功能区。
    function activeDoc() {
        try { return RW.adapter.active(); } catch (e) { return null; }
    }

    RW.stateKey = function () {
        if (!enabled()) return 'off';
        if (!localPath(activeDoc())) return 'na';
        if (pendingPath) return 'warn';
        return 'ok';
    };

    RW.stateLabel = function () {
        return { ok: '监测中', warn: '待更新', off: '已暂停', na: '不适用' }[RW.stateKey()];
    };

    RW.stateTip = function () {
        switch (RW.stateKey()) {
            case 'off': return '自动检查已暂停。点左侧"自动检查"恢复，或点"立即检查"手动比对一次。';
            case 'na': return '当前文档没有本地路径（未保存、云文档或在线协作），不做磁盘检测。';
            case 'warn': return '检测到外部修改，等待你确认是否刷新。见右侧提示条。';
            default: return '正在监测当前文档的磁盘变化，每 2 秒比对一次。';
        }
    };

    function hhmmss(t) {
        if (!t) return '尚未检查';
        var d = new Date(t);
        function p(n) { return (n < 10 ? '0' : '') + n; }
        return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
    }

    RW.statusInfo = function () {
        var doc = activeDoc();
        var p = localPath(doc);
        var pane = null;
        try {
            var get = RW.method('GetTaskPane');
            pane = (paneId && get) ? get(paneId) : null;
        } catch (e) {}
        var out = [
            '状态：' + RW.stateLabel(),
            '组件：' + RW.typeName,
            '当前文档：' + (doc && doc.Name ? doc.Name : '（无）'),
            '自动检查：' + (enabled() ? '开，每 ' + POLL_MS + 'ms 一次' : '关'),
            '最近检查：' + hhmmss(lastCheckAt),
            '待确认：' + (pendingPath || '无'),
            '提示条：' + (pane ? (pane.Visible ? '可见' : '已隐藏')
                              : (paneId ? '查询失败' : '此组件不支持，改用确认框'))
        ];
        if (RW.stateKey() === 'warn') {
            out.push('', pane ? '右侧提示条里选择"刷新最新版本"或"忽略"。'
                              : '下次检测到变化时会弹确认框。');
        }
        RW.say(out.join('\n'));
    };

    RW.diag = function () {
        var doc = null;
        try { doc = RW.adapter.active(); } catch (e) {}
        var p = localPath(doc);
        var s = p ? RW.statOf(p) : null;
        var out = [
            '组件：' + RW.typeName + '（' + RW.type + '）',
            '自动检查：' + (enabled() ? '开' : '关') + '，轮询 ' + POLL_MS + 'ms',
            '当前文档：' + (p || '（无本地路径，不检测）'),
            'FileSystem.stat：' + (RW.hasStat() ? '有' : '无（已退回内容哈希）'),
            '元数据：' + (s ? ('size=' + s.size + (s.mtime ? ' mtime=' + s.mtime : ' hash=' + s.hash)) : '读取失败'),
            '基线快照：' + (p && SNAP[p] ? RW.snapKey(SNAP[p]) : '无'),
            '当前快照：' + (s ? RW.snapKey(s) : '读取失败'),
            '两者一致：' + (p && SNAP[p] && s ? (RW.sameSnap(SNAP[p], s) ? '是' : '否') : '—'),
            '状态类别：' + RW.stateKey() + '，待确认：' + (pendingPath || '无'),
            '最近点击：' + lastActionTrace,
            'ApiEvent：' + (RW.prop('ApiEvent') ? '有' : '无'),
            '功能区：' + (ribbonUI ? '已连接' : '未连接'),
            '根对象：' + RW.roots().length + ' 个，CreateTaskPane=' + (RW.method('CreateTaskPane') ? '有' : '无'),
            '提示条：' + (paneId ? '任务窗格 id=' + paneId
                                 : '不可用' + (paneErr ? '（' + paneErr + '）' : '，将改用确认框')),
            '备份：' + (function () {
                try { return typeof doc['SaveCopyAs'] === 'function' ? 'SaveCopyAs 可用' : 'SaveCopyAs 不可用'; }
                catch (e) { return '未知'; }
            })()
        ];
        RW.say(out.join('\n'));
    };
})();
