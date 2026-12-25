use crate::error::AppError;
use crate::AppState;
#[cfg(not(mobile))]
use rusqlite::{params, Connection};
#[cfg(not(mobile))]
use std::sync::atomic::{AtomicBool, Ordering};
#[cfg(not(mobile))]
use tauri::menu::{MenuBuilder, MenuEvent, MenuItemBuilder};
use tauri::{AppHandle, State};
#[cfg(not(mobile))]
use tauri::{Emitter, Manager};

/// 记录进入番茄全屏沉浸时是否临时隐藏了置顶悬浮窗，以便退出全屏或停止番茄时无损恢复
#[cfg(not(mobile))]
static WIDGET_HIDDEN_FOR_POMO_FULLSCREEN: AtomicBool = AtomicBool::new(false);

/// 读取布尔型配置键（`"0"` 视为 false，其余非空值或 `"1"` 视为 true；缺省返回 `default`）。
#[cfg(not(mobile))]
pub fn read_bool_setting(conn: &Connection, key: &str, default: bool) -> bool {
    conn.query_row(
        "SELECT value FROM settings WHERE key = ?1",
        params![key],
        |row| row.get::<_, String>(0),
    )
    .ok()
    .map(|v| v != "0")
    .unwrap_or(default)
}

#[cfg(not(mobile))]
pub fn read_string_setting(conn: &Connection, key: &str) -> Option<String> {
    conn.query_row(
        "SELECT value FROM settings WHERE key = ?1",
        params![key],
        |row| row.get::<_, String>(0),
    )
    .ok()
}

#[cfg(not(mobile))]
pub fn is_widget_enabled(app: &AppHandle) -> bool {
    app.try_state::<AppState>()
        .and_then(|state| {
            state
                .db()
                .ok()
                .map(|db| read_bool_setting(&db, "widget_enabled", true))
        })
        .unwrap_or(true)
}

#[cfg(not(mobile))]
pub fn is_widget_pinned(app: &AppHandle) -> bool {
    app.try_state::<AppState>()
        .and_then(|state| {
            state
                .db()
                .ok()
                .map(|db| read_bool_setting(&db, "widget_pinned", false))
        })
        .unwrap_or(false)
}

/// 根据显示器工作区（物理像素）与缩放系数计算窗口右下角初始物理坐标，
/// 修复先前把逻辑像素直接传给 PhysicalPosition 导致 HiDPI 屏幕居中偏位的问题。
#[cfg(not(mobile))]
#[allow(clippy::too_many_arguments)]
pub fn compute_default_corner_physical_pos(
    work_x: i32,
    work_y: i32,
    work_w: i32,
    work_h: i32,
    scale: f64,
    logical_w: f64,
    logical_h: f64,
    margin_right: f64,
    margin_bottom: f64,
) -> (i32, i32) {
    let s = if scale.is_finite() && scale > 0.0 {
        scale
    } else {
        1.0
    };
    let phys_w = (logical_w * s).round() as i32;
    let phys_h = (logical_h * s).round() as i32;
    let phys_mr = (margin_right * s).round() as i32;
    let phys_mb = (margin_bottom * s).round() as i32;
    let x = (work_x + work_w - phys_w - phys_mr).max(work_x);
    let y = (work_y + work_h - phys_h - phys_mb).max(work_y);
    (x, y)
}

/// 主窗口退到托盘/隐藏时统一调用：若启用悬浮窗则显示、发射 `widget-shown`
/// 与 `widget-visibility-changed(true)`，并在独立番茄窗非全屏时自动交接隐藏。
#[cfg(not(mobile))]
pub fn show_widget_for_tray(app: &AppHandle) -> Result<(), AppError> {
    if !is_widget_enabled(app) {
        return Ok(());
    }
    if let Some(widget) = app.get_webview_window("widget") {
        widget
            .show()
            .map_err(|e| AppError::Generic(e.to_string()))?;
        let _ = app.emit_to("widget", "widget-shown", ());
        let _ = app.emit("widget-visibility-changed", true);

        // 悬浮窗已展示，若独立番茄小窗非全屏则交接给悬浮窗融合承载，避免桌面双番茄窗打架
        if let Some(pomo) = app.get_webview_window("pomodoro") {
            let is_full = pomo.is_fullscreen().unwrap_or(false);
            if !is_full && pomo.is_visible().unwrap_or(false) {
                let _ = pomo.hide();
            }
        }
    }
    Ok(())
}

/// 主窗口恢复显示时统一调用：未钉住则隐藏悬浮窗并广播 `widget-visibility-changed(false)`；
/// 已钉住（widget_pinned='1'）则保持悬浮窗与主窗口共存。
#[cfg(not(mobile))]
pub fn hide_widget_if_unpinned(app: &AppHandle) -> Result<(), AppError> {
    if is_widget_pinned(app) {
        return Ok(());
    }
    WIDGET_HIDDEN_FOR_POMO_FULLSCREEN.store(false, Ordering::SeqCst);
    if let Some(widget) = app.get_webview_window("widget") {
        let was_visible = widget.is_visible().unwrap_or(false);
        widget
            .hide()
            .map_err(|e| AppError::Generic(e.to_string()))?;
        if was_visible {
            let _ = app.emit("widget-visibility-changed", false);
        }
    }
    Ok(())
}

/// 激活已运行的主窗口（托盘 / 再次启动 Desktop 图标等场景共用）。
/// 必须走 Tauri 窗口 API，不要从其他进程直接调用 Win32 ShowWindow：那会绕过 tao
/// 的窗口状态缓存，导致之后的 hide()、关闭按钮失效。
#[cfg(not(mobile))]
pub fn activate_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
    let _ = hide_widget_if_unpinned(app);
}

/// 全局一次性注册的悬浮窗原生右键菜单事件处理器（避免每次弹窗叠加注册导致监听泄漏）。
#[cfg(not(mobile))]
pub fn handle_widget_menu_event(app: &AppHandle, event: &MenuEvent) {
    match event.id().as_ref() {
        "widget_show_main" => {
            activate_main_window(app);
        }
        "widget_form_bubble" | "widget_form_drawer" | "widget_form_ticker" => {
            let form = match event.id().as_ref() {
                "widget_form_drawer" => "drawer",
                "widget_form_ticker" => "ticker",
                _ => "bubble",
            };
            if let Some(state) = app.try_state::<AppState>() {
                if let Ok(db) = state.db() {
                    let _ = db.execute(
                        "INSERT OR REPLACE INTO settings (key, value) VALUES ('widget_form', ?1)",
                        params![form],
                    );
                }
            }
            let _ = app.emit("widget-form-changed", form);
        }
        "widget_toggle_drawer_side" => {
            let next_side = app
                .try_state::<AppState>()
                .and_then(|state| {
                    state.db().ok().map(|db| {
                        let cur = read_string_setting(&db, "widget_drawer_side")
                            .unwrap_or_else(|| "right".to_string());
                        let next = if cur == "left" { "right" } else { "left" };
                        let _ = db.execute(
                            "INSERT OR REPLACE INTO settings (key, value) VALUES ('widget_drawer_side', ?1)",
                            params![next],
                        );
                        next
                    })
                })
                .unwrap_or("left");
            let _ = app.emit("widget-drawer-side-changed", next_side);
        }
        "widget_toggle_pin" => {
            let next = !is_widget_pinned(app);
            if let Some(state) = app.try_state::<AppState>() {
                if let Ok(db) = state.db() {
                    let _ = db.execute(
                        "INSERT OR REPLACE INTO settings (key, value) VALUES ('widget_pinned', ?1)",
                        params![if next { "1" } else { "0" }],
                    );
                }
            }
            let _ = app.emit("widget-pinned-changed", next);
        }
        "widget_hide" => {
            if let Some(w) = app.get_webview_window("widget") {
                let _ = w.hide();
            }
            if let Some(state) = app.try_state::<AppState>() {
                if let Ok(db) = state.db() {
                    let _ = db.execute(
                        "INSERT OR REPLACE INTO settings (key, value) VALUES ('widget_enabled', '0')",
                        params![],
                    );
                }
            }
            let _ = app.emit("widget-enabled-changed", false);
            let _ = app.emit("widget-visibility-changed", false);
        }
        _ => {}
    }
}

#[cfg(not(mobile))]
#[tauri::command]
pub fn hide_to_tray(app: AppHandle, _state: State<AppState>) -> Result<(), AppError> {
    if let Some(window) = app.get_webview_window("main") {
        window
            .hide()
            .map_err(|e| AppError::Generic(e.to_string()))?;
    }
    show_widget_for_tray(&app)
}

#[cfg(mobile)]
#[tauri::command]
pub fn hide_to_tray(_app: AppHandle, _state: State<AppState>) -> Result<(), AppError> {
    Ok(())
}

#[cfg(not(mobile))]
#[tauri::command(rename_all = "snake_case")]
pub fn show_main_from_widget(app: AppHandle, task_id: Option<String>) -> Result<(), AppError> {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        window
            .show()
            .map_err(|e| AppError::Generic(e.to_string()))?;
        window
            .set_focus()
            .map_err(|e| AppError::Generic(e.to_string()))?;
    }
    if let Some(tid) = task_id {
        if !tid.trim().is_empty() {
            let _ = app.emit_to("main", "open-task-in-main", serde_json::json!({ "taskId": tid }));
        }
    }
    hide_widget_if_unpinned(&app)
}

#[cfg(mobile)]
#[tauri::command(rename_all = "snake_case")]
pub fn show_main_from_widget(_app: AppHandle, _task_id: Option<String>) -> Result<(), AppError> {
    Ok(())
}

#[cfg(not(mobile))]
#[tauri::command]
pub fn show_widget_context_menu(
    app: AppHandle,
    state: State<AppState>,
    _x: f64,
    _y: f64,
) -> Result<(), AppError> {
    if let Some(widget) = app.get_webview_window("widget") {
        let (current_form, drawer_side, pinned) = state
            .db()
            .ok()
            .map(|db| {
                (
                    read_string_setting(&db, "widget_form").unwrap_or_else(|| "bubble".to_string()),
                    read_string_setting(&db, "widget_drawer_side")
                        .unwrap_or_else(|| "right".to_string()),
                    read_bool_setting(&db, "widget_pinned", false),
                )
            })
            .unwrap_or_else(|| ("bubble".to_string(), "right".to_string(), false));

        let show_item = MenuItemBuilder::with_id("widget_show_main", "打开主界面")
            .build(&app)
            .map_err(|e| AppError::Generic(e.to_string()))?;
        let form_bubble = MenuItemBuilder::with_id(
            "widget_form_bubble",
            if current_form == "bubble" { "✓ 精工悬浮球" } else { "   精工悬浮球" },
        )
        .build(&app)
        .map_err(|e| AppError::Generic(e.to_string()))?;
        let form_drawer = MenuItemBuilder::with_id(
            "widget_form_drawer",
            if current_form == "drawer" { "✓ 侧边抽屉条" } else { "   侧边抽屉条" },
        )
        .build(&app)
        .map_err(|e| AppError::Generic(e.to_string()))?;
        let form_ticker = MenuItemBuilder::with_id(
            "widget_form_ticker",
            if current_form == "ticker" { "✓ 当前聚焦条" } else { "   当前聚焦条" },
        )
        .build(&app)
        .map_err(|e| AppError::Generic(e.to_string()))?;
        let pin_item = MenuItemBuilder::with_id(
            "widget_toggle_pin",
            if pinned { "取消钉住常驻" } else { "钉住常驻悬浮窗" },
        )
        .build(&app)
        .map_err(|e| AppError::Generic(e.to_string()))?;
        let hide_item = MenuItemBuilder::with_id("widget_hide", "不再显示悬浮窗")
            .build(&app)
            .map_err(|e| AppError::Generic(e.to_string()))?;

        let mut builder = MenuBuilder::new(&app)
            .item(&show_item)
            .separator()
            .item(&form_bubble)
            .item(&form_drawer)
            .item(&form_ticker)
            .separator();

        if current_form == "drawer" {
            let side_item = MenuItemBuilder::with_id(
                "widget_toggle_drawer_side",
                if drawer_side == "left" {
                    "停靠到右屏边"
                } else {
                    "停靠到左屏边"
                },
            )
            .build(&app)
            .map_err(|e| AppError::Generic(e.to_string()))?;
            builder = builder.item(&side_item);
        }

        let menu = builder
            .item(&pin_item)
            .item(&hide_item)
            .build()
            .map_err(|e| AppError::Generic(e.to_string()))?;

        widget
            .popup_menu(&menu)
            .map_err(|e| AppError::Generic(e.to_string()))?;
    }
    Ok(())
}

#[cfg(mobile)]
#[tauri::command]
pub fn show_widget_context_menu(
    _app: AppHandle,
    _state: State<AppState>,
    _x: f64,
    _y: f64,
) -> Result<(), AppError> {
    Ok(())
}

#[cfg(not(mobile))]
#[tauri::command]
pub fn show_pomodoro_window(app: AppHandle) -> Result<(), AppError> {
    // 若主悬浮窗当前可见，则由悬浮窗动态胶囊/聚焦条/控制栏承载番茄专注，避免弹出重复独立小窗
    let widget_visible = app
        .get_webview_window("widget")
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false);
    if widget_visible {
        return Ok(());
    }
    if let Some(win) = app.get_webview_window("pomodoro") {
        win.show().map_err(|e| AppError::Generic(e.to_string()))?;
    }
    Ok(())
}

#[cfg(mobile)]
#[tauri::command]
pub fn show_pomodoro_window(_app: AppHandle) -> Result<(), AppError> {
    Ok(())
}

#[cfg(not(mobile))]
#[tauri::command]
pub fn hide_pomodoro_window(app: AppHandle) -> Result<(), AppError> {
    if let Some(win) = app.get_webview_window("pomodoro") {
        let _ = win.set_fullscreen(false);
        win.hide().map_err(|e| AppError::Generic(e.to_string()))?;
    }
    if WIDGET_HIDDEN_FOR_POMO_FULLSCREEN.swap(false, Ordering::SeqCst) && is_widget_enabled(&app) {
        if let Some(widget) = app.get_webview_window("widget") {
            let _ = widget.show();
            let _ = app.emit_to("widget", "widget-shown", ());
            let _ = app.emit("widget-visibility-changed", true);
        }
    }
    Ok(())
}

#[cfg(mobile)]
#[tauri::command]
pub fn hide_pomodoro_window(_app: AppHandle) -> Result<(), AppError> {
    Ok(())
}

#[cfg(not(mobile))]
#[tauri::command]
pub fn enter_pomodoro_fullscreen(app: AppHandle) -> Result<(), AppError> {
    // 临时隐藏置顶悬浮窗，避免悬浮球/钉住面板浮在全屏番茄时钟画面之上
    if let Some(widget) = app.get_webview_window("widget") {
        if widget.is_visible().unwrap_or(false) {
            let _ = widget.hide();
            WIDGET_HIDDEN_FOR_POMO_FULLSCREEN.store(true, Ordering::SeqCst);
        }
    }
    if let Some(win) = app.get_webview_window("pomodoro") {
        win.show().map_err(|e| AppError::Generic(e.to_string()))?;
        let _ = win.set_focus();
        let _ = app.emit_to("pomodoro", "pomodoro-enter-fullscreen", ());
    }
    Ok(())
}

#[cfg(mobile)]
#[tauri::command]
pub fn enter_pomodoro_fullscreen(_app: AppHandle) -> Result<(), AppError> {
    Ok(())
}

#[cfg(not(mobile))]
#[tauri::command]
pub fn exit_pomodoro_fullscreen(app: AppHandle) -> Result<(), AppError> {
    let restore_widget = WIDGET_HIDDEN_FOR_POMO_FULLSCREEN.swap(false, Ordering::SeqCst);
    if restore_widget && is_widget_enabled(&app) {
        if let Some(widget) = app.get_webview_window("widget") {
            let _ = widget.show();
            let _ = app.emit_to("widget", "widget-shown", ());
            let _ = app.emit("widget-visibility-changed", true);
        }
    }
    if let Some(win) = app.get_webview_window("pomodoro") {
        let _ = win.set_fullscreen(false);
        let widget_visible = restore_widget
            || app
                .get_webview_window("widget")
                .and_then(|w| w.is_visible().ok())
                .unwrap_or(false);
        if widget_visible {
            let _ = win.hide();
        }
    }
    Ok(())
}

#[cfg(mobile)]
#[tauri::command]
pub fn exit_pomodoro_fullscreen(_app: AppHandle) -> Result<(), AppError> {
    Ok(())
}

/// 原子更新悬浮窗的物理坐标与尺寸：
/// Windows 上通过单次 Win32 `SetWindowPos` 同步提交位置与尺寸，避免 `set_size` 与 `set_position`
/// 分两步执行造成中间帧残影闪现。
#[cfg(not(mobile))]
#[tauri::command(rename_all = "snake_case")]
pub fn set_widget_bounds(
    app: AppHandle,
    x: i32,
    y: i32,
    width: u32,
    height: u32,
) -> Result<(), AppError> {
    if let Some(widget) = app.get_webview_window("widget") {
        #[cfg(target_os = "windows")]
        {
            #[link(name = "user32")]
            extern "system" {
                fn SetWindowPos(
                    hWnd: *mut std::ffi::c_void,
                    hWndInsertAfter: *mut std::ffi::c_void,
                    X: i32,
                    Y: i32,
                    cx: i32,
                    cy: i32,
                    uFlags: u32,
                ) -> i32;
            }
            const SWP_NOZORDER: u32 = 0x0004;
            const SWP_NOACTIVATE: u32 = 0x0010;
            if let Ok(hwnd) = widget.hwnd() {
                let ok = unsafe {
                    SetWindowPos(
                        hwnd.0 as *mut std::ffi::c_void,
                        std::ptr::null_mut(),
                        x,
                        y,
                        width as i32,
                        height as i32,
                        SWP_NOZORDER | SWP_NOACTIVATE,
                    )
                };
                if ok != 0 {
                    return Ok(());
                }
            }
        }
        widget
            .set_size(tauri::PhysicalSize::new(width, height))
            .map_err(|e| AppError::Generic(e.to_string()))?;
        widget
            .set_position(tauri::PhysicalPosition::new(x, y))
            .map_err(|e| AppError::Generic(e.to_string()))?;
    }
    Ok(())
}

#[cfg(mobile)]
#[tauri::command(rename_all = "snake_case")]
pub fn set_widget_bounds(
    _app: AppHandle,
    _x: i32,
    _y: i32,
    _width: u32,
    _height: u32,
) -> Result<(), AppError> {
    Ok(())
}

#[cfg(all(test, not(mobile)))]
mod tests {
    use super::*;

    #[test]
    fn computes_corner_pos_correctly_at_100_percent_dpi() {
        let (x, y) = compute_default_corner_physical_pos(
            0, 0, 1920, 1040, 1.0, 348.0, 484.0, 16.0, 16.0,
        );
        assert_eq!(x, 1920 - 348 - 16);
        assert_eq!(y, 1040 - 484 - 16);
    }

    #[test]
    fn computes_corner_pos_correctly_at_150_and_200_percent_dpi() {
        // 2560x1440 屏 150% 缩放，工作区高 1380 物理像素
        let (x150, y150) = compute_default_corner_physical_pos(
            0, 0, 2560, 1380, 1.5, 348.0, 484.0, 16.0, 16.0,
        );
        assert_eq!(x150, 2560 - 522 - 24);
        assert_eq!(y150, 1380 - 726 - 24);

        // 3840x2160 屏 200% 缩放，带副屏正偏移
        let (x200, y200) = compute_default_corner_physical_pos(
            1920, 0, 3840, 2080, 2.0, 348.0, 484.0, 16.0, 16.0,
        );
        assert_eq!(x200, 1920 + 3840 - 696 - 32);
        assert_eq!(y200, 2080 - 968 - 32);
    }

    #[test]
    fn clamps_to_work_area_origin_on_tiny_screen() {
        let (x, y) = compute_default_corner_physical_pos(
            100, 50, 200, 200, 1.0, 348.0, 484.0, 16.0, 16.0,
        );
        assert_eq!(x, 100);
        assert_eq!(y, 50);
    }

    #[test]
    fn reads_bool_setting_with_default_and_overrides() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute(
            "CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
            [],
        )
        .unwrap();
        assert!(read_bool_setting(&conn, "widget_enabled", true));
        assert!(!read_bool_setting(&conn, "widget_pinned", false));

        conn.execute(
            "INSERT INTO settings (key, value) VALUES ('widget_enabled', '0'), ('widget_pinned', '1')",
            [],
        )
        .unwrap();
        assert!(!read_bool_setting(&conn, "widget_enabled", true));
        assert!(read_bool_setting(&conn, "widget_pinned", false));
    }
}
