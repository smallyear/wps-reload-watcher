(function () {
    function A() { return RW.app(); }

    // 三套宿主对象模型不同：文档 / 工作簿 / 演示文稿，各自实现 取当前、打开、关闭、记录光标、恢复光标
    var ADAPTERS = {
        wps: {
            active: function () { return A().ActiveDocument || null; },
            open: function (p) { return A().Documents.Open(p); },
            close: function (d) { d.Close(0); },                     // wdDoNotSaveChanges
            pos: function () {
                try { return A().Selection.Start; } catch (e) { return 0; }
            },
            restore: function (d, p) {
                try { d.Range(p, p).Select(); } catch (e) {}
            }
        },
        et: {
            active: function () { return A().ActiveWorkbook || null; },
            open: function (p) { return A().Workbooks.Open(p); },
            close: function (w) { w.Close(false); },
            pos: function () {
                try { return { sheet: A().ActiveSheet.Name, addr: A().ActiveCell.Address }; } catch (e) { return null; }
            },
            restore: function (w, p) {
                if (!p) return;
                try { w.Sheets(p.sheet).Range(p.addr).Select(); } catch (e) {}
            }
        },
        wpp: {
            active: function () { return A().ActivePresentation || null; },
            open: function (p) { return A().Presentations.Open(p); },
            close: function (p) {
                // 演示文稿的 Close 在不同版本上参数支持不一致：带「不保存」参数被拒时，
                // 先抹掉未保存标记再关，避免弹保存对话框把重载卡在这里。
                try { p.Close(0); return; } catch (e) {}
                try { if (p.Saved === false || p.Saved === 0) p.Saved = true; } catch (e2) {}
                p.Close();
            },
            pos: function () {
                try { return A().ActiveWindow.View.Slide.SlideIndex; } catch (e) { return 1; }
            },
            restore: function (p, i) {
                try { A().ActiveWindow.View.GotoSlide(i); } catch (e) {}
            }
        }
    };

    RW.type = RW.detectType();
    RW.adapter = ADAPTERS[RW.type] || ADAPTERS.wps;
    RW.typeName = ({ wps: '文字', et: '表格', wpp: '演示' })[RW.type] || RW.type;
    RW.log('宿主组件', RW.typeName);
})();
