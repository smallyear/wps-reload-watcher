(function () {
    // 取文件系统接口。优先 Application.FileSystem，退回全局 wps.FileSystem
    function fsApi() {
        try { if (RW.app().FileSystem) return RW.app().FileSystem; } catch (e) {}
        try { if (window.wps && wps.FileSystem) return wps.FileSystem; } catch (e) {}
        return null;
    }

    RW.hasStat = function () {
        var f = fsApi();
        return !!(f && typeof f.stat === 'function');
    };

    // 只取 size + mtime，不读文件内容
    RW.statOf = function (path) {
        var f = fsApi();
        if (!f || !path) return null;

        if (typeof f.stat === 'function') {
            try {
                var st = f.stat(path);
                if (st && typeof st.size === 'number') {
                    return { size: st.size, mtime: st.mtimeMs || 0 };
                }
            } catch (e) {
                RW.log('stat 失败，退回内容哈希', e && e.message);
            }
        }

        // 兜底：读全量算 djb2 哈希（docx 通常几 MB，可接受）
        try {
            var bin = f.readAsBinaryString(path);
            if (typeof bin !== 'string') return null;   // 读取失败返回 false
            var h = 5381;
            for (var i = 0; i < bin.length; i++) h = ((h << 5) + h + (bin.charCodeAt(i) & 0xff)) | 0;
            return { size: bin.length, mtime: 0, hash: h };
        } catch (e) {
            RW.log('读取文件失败', e && e.message);
            return null;
        }
    };

    // 任一快照缺失时返回 true（视为「没有变化」）：宁可漏报一次，
    // 也不要在读不到元数据时误弹提示打断用户。
    RW.sameSnap = function (a, b) {
        if (!a || !b) return true;
        if (a.size !== b.size) return false;
        if (a.mtime && b.mtime) return a.mtime === b.mtime;
        return a.hash === b.hash;
    };

    RW.snapKey = function (s) {
        return s ? (s.size + ':' + (s.mtime || s.hash)) : '';
    };
})();
