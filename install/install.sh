#!/bin/sh
# ReloadWatcher 离线加载项安装脚本（macOS / Linux 共用）
#
# 做三件事：
#   1. 把加载项目录拷到 WPS 的 jsaddons 目录
#   2. 合并（不是覆盖）publish.xml，保留机器上已有的其他加载项
#   3. 清掉同名的旧版本目录
#
# 参数：uninstall 撤销安装；-y 跳过确认

set -u

NAME="ReloadWatcher"
SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
SRC_ROOT="$SCRIPT_DIR/jsaddons"
ACTION="install"
ASSUME_YES=0

for arg in "$@"; do
    case "$arg" in
        uninstall) ACTION="uninstall" ;;
        -y|--yes)  ASSUME_YES=1 ;;
    esac
done

say()  { printf '%s\n' "$*"; }
warn() { printf '[!] %s\n' "$*"; }
err()  { printf '[x] %s\n' "$*" >&2; }

pause_exit() {
    code=$1
    if [ -t 0 ]; then
        printf '\n按回车关闭...'
        read -r _ || true
    fi
    exit "$code"
}

# 备份轮转：同前缀只留最近 3 个，反复安装不会堆一大堆 .bak.<时间戳>
prune_backups() {
    ls -1t "$1"* 2>/dev/null | tail -n +4 | while IFS= read -r old; do
        rm -f "$old"
    done
    return 0
}

# ---------- 定位目标目录 ----------

if [ "$(uname -s)" = "Darwin" ]; then
    PLATFORM="macOS"
    # 国际版在 .global 容器，国内版在 com.kingsoft.wpsoffice.mac 容器，老版本在家目录
    CANDIDATES="$HOME/Library/Containers/com.kingsoft.wpsoffice.mac.global/Data/.kingsoft/wps/jsaddons
$HOME/Library/Containers/com.kingsoft.wpsoffice.mac/Data/.kingsoft/wps/jsaddons
$HOME/.kingsoft/wps/jsaddons"
else
    PLATFORM="Linux"
    CANDIDATES="$HOME/.local/share/Kingsoft/wps/jsaddons
$HOME/.local/share/kingsoft/wps/jsaddons"
fi

# 返回 0 表示这个候选目录可用（已存在，或其上级就是 WPS 的数据目录）
usable() {
    d=$1
    [ -d "$d" ] && return 0
    parent=$(dirname "$d")
    [ -d "$parent" ] && return 0
    return 1
}

# ---------- 目标路径收集 ----------

TARGETS=""
printf '%s\n' "$CANDIDATES" | while IFS= read -r d; do
    [ -n "$d" ] || continue
    if usable "$d"; then
        printf '%s\n' "$d"
    fi
done > "$SCRIPT_DIR/.rw-targets.$$"

TARGETS=$(cat "$SCRIPT_DIR/.rw-targets.$$" 2>/dev/null)
rm -f "$SCRIPT_DIR/.rw-targets.$$"

if [ -z "$TARGETS" ]; then
    err "没有找到 WPS 的 jsaddons 目录。请先启动一次 WPS，确认已安装，再重试。"
    say "已尝试的位置："
    printf '%s\n' "$CANDIDATES" | sed 's/^/  /'
    pause_exit 1
fi

say ""
say "平台：$PLATFORM"
say "将写入以下位置："
printf '%s\n' "$TARGETS" | sed 's/^/  /'
say ""

if [ "$ASSUME_YES" -ne 1 ] && [ -t 0 ]; then
    printf '继续？[Y/n] '
    read -r ans
    case "$ans" in
        n|N|no|NO) say "已取消。"; pause_exit 0 ;;
    esac
fi

# ---------- 卸载 ----------

if [ "$ACTION" = "uninstall" ]; then
    printf '%s\n' "$TARGETS" | while IFS= read -r dir; do
        [ -n "$dir" ] || continue
        [ -d "$dir" ] || continue
        for old in "$dir/${NAME}_"*; do
            [ -d "$old" ] && rm -rf "$old" && say "已删除 $(basename "$old")"
        done
        pub="$dir/publish.xml"
        if [ -f "$pub" ]; then
            cp "$pub" "$pub.bak.$(date +%Y%m%d%H%M%S)"
            prune_backups "$pub.bak."
            tmp="$pub.tmp$$"
            {
                printf '<?xml version="1.0" encoding="UTF-8"?>\n<jsplugins>\n'
                tr -d '\r' < "$pub" \
                    | grep -v '<?xml' \
                    | grep -vE '^[[:space:]]*</?jsplugins[[:space:]]*/?>[[:space:]]*$' \
                    | grep -v "name=\"$NAME\"" \
                    | grep -v '^[[:space:]]*$' || true
                printf '</jsplugins>\n'
            } > "$tmp"
            mv "$tmp" "$pub"
            say "已从 $(basename "$(dirname "$dir")")/jsaddons/publish.xml 移除 $NAME"
        fi
    done
    say ""
    say "卸载完成。重启 WPS 后页签会消失。"
    pause_exit 0
fi

# ---------- 安装 ----------

# 修正授权记录用的小脚本。WPS 按 name 在 authaddin.json 里记开关和路径，
# 三个组件各有一份，彼此独立。这里做三件事：
#   1. 删除指向本地开发服务（127.0.0.1 / localhost）的在线记录 —— 服务已停，
#      留着会让 WPS 优先去加载一个连不上的地址，页签直接不出现
#   2. 把指向旧版本目录的路径改成本次安装的目录名 —— 旧目录在升级时已被删，
#      路径不改就会加载失败（实测表格最容易中招）
#   3. 把开关置为启用
AUTH_PY="$SCRIPT_DIR/.rw-auth.$$.py"
cat > "$AUTH_PY" <<'PY'
import json, os, re, sys
path, name, dest = sys.argv[1], sys.argv[2], sys.argv[3]
if not os.path.isfile(path):
    sys.exit(0)
try:
    data = json.load(open(path, encoding='utf-8'))
except Exception:
    sys.exit(0)

pat = re.compile(r'^(.*[/\\])(' + re.escape(name) + r'_[^/\\]+)$')
enabled = moved = dropped = 0

for blk in data.values():
    if not isinstance(blk, dict):
        continue
    dead = []
    for k, v in blk.items():
        if k == 'namelist' or not isinstance(v, dict):
            continue
        if v.get('name') != name:
            continue
        p = str(v.get('path') or '')
        if '127.0.0.1' in p or 'localhost' in p:
            dead.append(k)
            continue
        m = pat.match(p)
        if m and dest and m.group(2) != dest:
            v['path'] = m.group(1) + dest
            moved += 1
        if v.get('enable') is not True:
            v['enable'] = True
            enabled += 1
    for k in dead:
        del blk[k]
        dropped += 1
    nl = blk.get('namelist')
    if dead and isinstance(nl, str):
        blk['namelist'] = ';'.join([x for x in nl.split(';') if x and x in blk])

if enabled or moved or dropped:
    json.dump(data, open(path, 'w', encoding='utf-8'), indent=4, ensure_ascii=False)
    print('  authaddin.json：启用 %d 条，修正版本路径 %d 条，清理在线残留 %d 条'
          % (enabled, moved, dropped))
PY

# 源目录：jsaddons 下唯一的 ReloadWatcher_<ver> 目录
SRC_DIR=""
for d in "$SRC_ROOT/${NAME}_"*; do
    [ -d "$d" ] && SRC_DIR="$d"
done
if [ -z "$SRC_DIR" ]; then
    err "找不到加载项目录，期望 $SRC_ROOT/${NAME}_<版本>"
    pause_exit 1
fi
DEST_NAME=$(basename "$SRC_DIR")
VERSION=${DEST_NAME#"${NAME}_"}

mismatch=0
printf '%s\n' "$TARGETS" | while IFS= read -r dir; do
    [ -n "$dir" ] || continue
    mkdir -p "$dir" || { err "无法创建 $dir"; continue; }

    # 清理旧版本，避免 WPS 读到过期目录
    for old in "$dir/${NAME}_"*; do
        [ -d "$old" ] || continue
        [ "$(basename "$old")" = "$DEST_NAME" ] && continue
        rm -rf "$old" && say "已清理旧版本 $(basename "$old")"
    done

    rm -rf "$dir/$DEST_NAME"
    cp -R "$SRC_DIR" "$dir/$DEST_NAME" || { err "拷贝失败：$dir"; continue; }
    say "已安装 $DEST_NAME  ->  $dir"

    # 合并 publish.xml：保留他人条目，替换自己的
    pub="$dir/publish.xml"
    [ -f "$pub" ] && cp "$pub" "$pub.bak.$(date +%Y%m%d%H%M%S)" && prune_backups "$pub.bak."
    tmp="$pub.tmp$$"
    {
        printf '<?xml version="1.0" encoding="UTF-8"?>\n<jsplugins>\n'
        if [ -f "$pub" ]; then
            tr -d '\r' < "$pub" \
                | grep -v '<?xml' \
                | grep -vE '^[[:space:]]*</?jsplugins[[:space:]]*/?>[[:space:]]*$' \
                | grep -v "name=\"$NAME\"" \
                | grep -v '^[[:space:]]*$' || true
        fi
        for t in wps et wpp; do
            printf '  <jsplugin name="%s" type="%s" url="%s" version="%s" enable="enable_dev" install="null" customDomain=""/>\n' \
                "$NAME" "$t" "$DEST_NAME" "$VERSION"
        done
        printf '</jsplugins>\n'
    } > "$tmp"
    mv "$tmp" "$pub"
    say "已写入 publish.xml"

    # 修 authaddin.json：清在线残留、修正版本路径、置为启用
    if [ -f "$dir/authaddin.json" ]; then
        if command -v python3 >/dev/null 2>&1; then
            cp "$dir/authaddin.json" "$dir/authaddin.json.bak.$(date +%Y%m%d%H%M%S)" 2>/dev/null || true
            prune_backups "$dir/authaddin.json.bak."
            python3 "$AUTH_PY" "$dir/authaddin.json" "$NAME" "$DEST_NAME" || true
        else
            warn "未找到 python3，跳过 authaddin.json 修正（若某个组件不加载，去开发工具手动勾选）"
        fi
    fi
done

rm -f "$AUTH_PY"

say ""
say "安装完成。接下来："
say "  1. 完全退出 WPS（Cmd+Q / 关闭所有窗口），再重新打开"
say "  2. 功能区应出现「文档更新」页签"
say "  3. 若没有：打开「开发工具 → WPS 加载项」，在列表里启用 ReloadWatcher"
say "  4. 仍没有：到 https://github.com/smallyear/wps-reload-watcher/issues 提一个 Issue，"
say "     附上 jsaddons 目录下 publish.xml 的内容"
say ""
say "卸载：双击本脚本并带 uninstall 参数，或在终端执行 $0 uninstall"

pause_exit 0
