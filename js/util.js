var RW = window.RW = window.RW || {};

RW.log = function () {
    try {
        console.log.apply(console, ['[ReloadWatcher]'].concat([].slice.call(arguments)));
    } catch (e) {}
};

// 取 WPS 加载项根对象（Application 的别名是 wps）
RW.app = function () {
    try { if (window.wps && wps.Application) return wps.Application; } catch (e) {}
    return window.Application;
};

// wps 和 wps.Application 在部分组件里是不同对象，API 集合并不一致。
// 实测表格：wps.Application 上没有 CreateTaskPane / ApiEvent，而社区示例都是
// 直接调 wps.CreateTaskPane、wps.ApiEvent。所以取能力时要把候选对象都试一遍。
RW.roots = function () {
    var out = [];
    var app = null;
    try { app = RW.app(); } catch (e) {}
    function add(o) {
        if (!o) return;
        for (var i = 0; i < out.length; i++) if (out[i] === o) return;
        out.push(o);
    }
    add(app);
    try { add(window.wps); } catch (e) {}
    try { if (window.wps) add(window.wps.Application); } catch (e) {}
    try { add(window.Application); } catch (e) {}
    return out;
};

// 在候选根对象里找第一个有该方法的，返回调用包装；都找不到返回 null
RW.method = function (name) {
    var r = RW.roots();
    for (var i = 0; i < r.length; i++) {
        var o = r[i];
        try {
            if (o && typeof o[name] === 'function') {
                return (function (host) {
                    return function () { return host[name].apply(host, arguments); };
                })(o);
            }
        } catch (e) {}
    }
    return null;
};

// 在候选根对象里找第一个非空属性
RW.prop = function (name) {
    var r = RW.roots();
    for (var i = 0; i < r.length; i++) {
        try {
            var v = r[i] ? r[i][name] : null;
            if (v !== undefined && v !== null) return v;
        } catch (e) {}
    }
    return null;
};

// PluginStorage 必须和 banner.html 拿到同一个实例，否则两边读不到对方写的值。
// 所以这里用固定的候选顺序（wps 优先），banner.js 里用同一份顺序。
RW.storage = function () {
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
};

// 判断当前宿主组件：文字 / 表格 / 演示
RW.detectType = function () {
    var app = RW.app();
    try { if (app.Presentations) return 'wpp'; } catch (e) {}
    try { if (app.Workbooks) return 'et'; } catch (e) {}
    try { if (app.Documents) return 'wps'; } catch (e) {}
    return 'wps';
};

RW.say = function (msg) {
    try { RW.app().alert(msg); return; } catch (e) {}
    try { alert(msg); } catch (e2) {}
};

RW.ask = function (msg) {
    try {
        if (typeof RW.app().confirm === 'function') return !!RW.app().confirm(msg);
    } catch (e) {}
    try { return !!window.confirm(msg); } catch (e2) {}
    return false;
};
