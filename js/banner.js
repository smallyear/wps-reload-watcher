// 任务窗格提示条：只负责呈现和收集意图，真正的重载在主页面（index.html）里做
(function () {
    var POLL_MS = 400;
    var lastId = null;
    var busy = false;

    var el = {
        card: document.getElementById('card'),
        bar: document.getElementById('bar'),
        title: document.getElementById('title'),
        sub: document.getElementById('sub'),
        ok: document.getElementById('ok'),
        no: document.getElementById('no'),
        idle: document.getElementById('idle')
    };

    // 必须和主页面的 RW.storage() 用同一顺序取 PluginStorage，否则拿到的是
    // 两个不同的存储实例，读不到对方写的值。
    function storeApi() {
        var cands = [];
        try { cands.push(window.wps); } catch (e) {}
        try { if (window.wps) cands.push(window.wps.Application); } catch (e) {}
        try { cands.push(window.Application); } catch (e) {}
        for (var i = 0; i < cands.length; i++) {
            try {
                if (cands[i] && cands[i].PluginStorage) return cands[i].PluginStorage;
            } catch (e) {}
        }
        return null;
    }

    function read(k) {
        try {
            var ps = storeApi();
            if (!ps) return null;
            var v = ps.getItem(k);
            if (typeof v !== 'string' || !v) return null;
            return JSON.parse(v);
        } catch (e) { return null; }
    }

    function write(k, v) {
        try {
            var ps = storeApi();
            if (!ps) return false;
            ps.setItem(k, v ? JSON.stringify(v) : '');
            return true;
        } catch (e) { return false; }
    }

    function showIdle() {
        el.card.className = 'hide';
        el.idle.className = 'idle';
        busy = false;
        el.ok.disabled = false;
        el.no.disabled = false;
    }

    function render(d) {
        el.idle.className = 'idle hide';
        el.card.className = '';

        var force = !!d.note;                 // 备份失败 / 需要丢弃修改
        el.bar.className = force ? 'bar warn' : 'bar';
        el.title.textContent = '「' + (d.name || d.p) + '」已在磁盘上被修改';

        var sub = '';
        if (d.note) sub = d.note;
        else if (d.dirty) sub = '当前文档有未保存的修改，刷新前会自动备份一份。';
        else sub = '重新载入可以立即看到最新内容。';
        el.sub.textContent = sub;

        el.ok.textContent = force ? '仍然刷新（丢弃修改）' : (d.dirty ? '备份并刷新' : '刷新最新版本');
        el.no.textContent = '忽略';
        el.ok.disabled = false;
        el.no.disabled = false;
        busy = false;
    }

    function send(act, d) {
        if (busy) return;
        busy = true;
        el.ok.disabled = true;
        el.no.disabled = true;
        var ok = write('rw_action', { act: act, p: d.p, key: d.key, id: d.id });
        if (!ok) {
            el.sub.textContent = '无法与主页面通信，请改用功能区「立即检查并刷新」。';
            busy = false;
            el.ok.disabled = false;
            el.no.disabled = false;
        }
    }

    function poll() {
        var d = read('rw_pending');
        if (!d) {
            if (lastId !== null) { lastId = null; showIdle(); }
            return;
        }
        if (d.id !== lastId) {
            lastId = d.id;
            render(d);
        }
        window.__pending = d;
    }

    el.ok.addEventListener('click', function () {
        var d = window.__pending;
        if (!d) return;
        send(d.note ? 'forceReload' : 'reload', d);
    });

    el.no.addEventListener('click', function () {
        var d = window.__pending;
        if (!d) return;
        send('ignore', d);
    });

    showIdle();
    setInterval(poll, POLL_MS);
    setTimeout(poll, 50);
})();
