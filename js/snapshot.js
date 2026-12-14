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

    // ── 文件读写（备份退路用）────────────────────────────────
    // 备份退路需要在宿主没有另存能力时自己搬文件，这里只包一层，失败一律返回 false/null。

    RW.fs = fsApi;

    RW.readBin = function (path) {
        var f = fsApi();
        if (!f || typeof f.readAsBinaryString !== 'function') return null;
        try {
            var s = f.readAsBinaryString(path);
            return typeof s === 'string' ? s : null;
        } catch (e) { return null; }
    };

    RW.writeBin = function (path, data) {
        var f = fsApi();
        if (!f || typeof f.writeAsBinaryString !== 'function') return false;
        try { f.writeAsBinaryString(path, data); return true; } catch (e) { return false; }
    };

    // 读回长度：stat 读不到时用它判断文件到底有没有写成功
    function readLen(path) {
        var s = RW.readBin(path);
        return s === null ? -1 : s.length;
    }

    // 复制文件：优先原生 copy，退回「读全量 → 写全量」。
    // trace(msg) 可选：失败时把每一步的原因带回自检——这里全是权限与实现差异问题，
    // 光返回 false 无法判断卡在哪一步。
    RW.copyFile = function (src, dst, trace) {
        var t = trace || function () {};
        var f = fsApi();
        if (!f) { t('无 FileSystem'); return false; }

        if (typeof f.copy === 'function') {
            try {
                f.copy(src, dst);
                if (RW.statOf(dst)) return true;
                t('copy 无异常但无文件');
            } catch (e) { t('copy 抛错：' + (e && e.message || e)); }
        }

        var data = RW.readBin(src);
        if (data === null) { t('读取失败'); return false; }
        if (typeof f.writeAsBinaryString !== 'function') { t('无 writeAsBinaryString'); return false; }

        // 先按二进制字符串写
        try {
            f.writeAsBinaryString(dst, data);
            if (RW.statOf(dst) || readLen(dst) === data.length) return true;
            t('写字符串无异常但文件未出现（' + data.length + ' 字节）');
        } catch (e) { t('写字符串抛错：' + (e && e.message || e)); }

        // 部分实现只认 TypedArray
        try {
            var arr = new Uint8Array(data.length);
            for (var i = 0; i < data.length; i++) arr[i] = data.charCodeAt(i) & 0xff;
            f.writeAsBinaryString(dst, arr);
            if (RW.statOf(dst) || readLen(dst) === data.length) return true;
            t('写 Uint8Array 无异常但文件未出现');
        } catch (e2) { t('写 Uint8Array 抛错：' + (e2 && e2.message || e2)); }

        return false;
    };

    RW.removeFile = function (path) {
        var f = fsApi();
        if (!f || typeof f.remove !== 'function') return false;
        try { f.remove(path); return true; } catch (e) { return false; }
    };

    // 能否真的把文件写出来：写个探针再验证它是否出现。
    // WPS 文字的 writeAsBinaryString 会「调用成功但不产生文件」（macOS 沙箱拒绝写入时如此），
    // 所以只判断有没有抛异常是不够的，必须以文件是否真的出现为准。
    RW.canWrite = function (path) {
        var f = fsApi();
        if (!f || typeof f.writeAsBinaryString !== 'function') return false;
        try { f.writeAsBinaryString(path, 'rw'); } catch (e) { return false; }
        var ok = !!RW.statOf(path) || RW.readBin(path) === 'rw';
        if (ok) RW.removeFile(path);
        return ok;
    };
})();
