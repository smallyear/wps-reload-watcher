// 整个加载项中第一个执行的函数
function OnAddinLoad(ribbonUI) {
    try {
        if (typeof window.Application.ribbonUI !== 'object') window.Application.ribbonUI = ribbonUI;
    } catch (e) {}
    try { RW.attachRibbon(ribbonUI); } catch (e) {}
    try { RW.start(); } catch (e) { RW.log('启动失败', e && e.message); }
    return true;
}

// 图标路径相对加载项根目录，离线/在线一致
var RW_ICON = {
    btnCheckNow: 'assets/check.svg',
    btnToggle: 'assets/auto.svg',
    btnDiag: 'assets/diag.svg'
};

// 状态按钮的图标随状态变化
var RW_STATE_ICON = {
    ok: 'assets/state-ok.svg',
    warn: 'assets/state-warn.svg',
    off: 'assets/state-off.svg',
    na: 'assets/state-na.svg'
};

function OnGetImage(control) {
    return RW_ICON[control.Id] || RW_ICON.btnCheckNow;
}

function OnGetToggleLabel(control) {
    return RW.isEnabled() ? '自动检查' : '已暂停';
}

function OnGetTogglePressed(control) {
    return RW.isEnabled();
}

// ── 状态组 ────────────────────────────────────────────────

function OnGetStateLabel(control) {
    try { return RW.stateLabel(); } catch (e) { return ''; }
}

function OnGetStateImage(control) {
    try { return RW_STATE_ICON[RW.stateKey()] || RW_STATE_ICON.ok; } catch (e) { return RW_STATE_ICON.ok; }
}

function OnGetStateScreentip(control) {
    return '当前监测状态，点击查看详情';
}

function OnGetStateSupertip(control) {
    try { return RW.stateTip(); } catch (e) { return ''; }
}

// ── 提示文字 ──────────────────────────────────────────────

function OnGetScreentip(control) {
    switch (control.Id) {
        case 'btnCheckNow': return '立即比对一次磁盘文件';
        case 'btnDiag': return '输出诊断信息';
        default: return '';
    }
}

function OnGetSupertip(control) {
    switch (control.Id) {
        case 'btnCheckNow':
            return '立即检查当前文档在磁盘上是否被其他程序修改，有变化就提示刷新。\n会忽略你之前点过"忽略"的版本。';
        case 'btnDiag':
            return '输出组件类型、当前文档路径、FileSystem.stat 是否可用、备份能力等诊断信息。\n排查问题时用。';
        default:
            return '';
    }
}

function OnGetToggleScreentip(control) {
    return RW.isEnabled() ? '自动检查已开启' : '自动检查已暂停';
}

function OnGetToggleSupertip(control) {
    return RW.isEnabled()
        ? '每 2 秒检查一次当前文档的磁盘变化。点击可暂停。'
        : '自动检查已暂停，只有点击"立即检查"才会比对。点击此处恢复。';
}

function OnAction(control) {
    switch (control.Id) {
        case 'btnCheckNow':
            RW.checkNow();
            break;
        case 'btnToggle':
            RW.toggle();
            RW.refreshRibbon();
            break;
        case 'btnStatus':
            RW.statusInfo();
            break;
        case 'btnDiag':
            RW.diag();
            break;
    }
}
