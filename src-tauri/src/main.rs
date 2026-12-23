// 发布版不弹出控制台窗口
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use std::path::PathBuf;

use tauri::{
    menu::{MenuBuilder, MenuItemBuilder},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

const STATE_FILE_NAME: &str = "receipt-state.json";
const RECEIPT_WINDOW_PREFIX: &str = "receipt-";
const MAIN_WINDOW_LABEL: &str = "main";
const DEFAULT_GLOBAL_SHORTCUT: &str = "Alt+Shift+N";
/// 单份状态文件上限，防止异常数据把磁盘写满
const MAX_STATE_BYTES: usize = 8 * 1024 * 1024;

/// 状态文件位于系统分配的应用数据目录（%APPDATA%\com.receiptnote.lite）
fn state_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(STATE_FILE_NAME))
}

/// 小票 ID 会拼进窗口 label，只允许安全字符，杜绝构造非法 label
fn is_valid_receipt_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// 从本地持久化文件中读取上次保存的全局快捷键配置
fn read_saved_shortcut(app: &AppHandle) -> String {
    let Ok(path) = state_file_path(app) else {
        return DEFAULT_GLOBAL_SHORTCUT.to_string();
    };
    let Ok(raw) = fs::read_to_string(path) else {
        return DEFAULT_GLOBAL_SHORTCUT.to_string();
    };
    let Ok(json) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return DEFAULT_GLOBAL_SHORTCUT.to_string();
    };
    json.get("settings")
        .and_then(|s| s.get("globalShortcut"))
        .and_then(|v| v.as_str())
        .map(ToOwned::to_owned)
        .unwrap_or_else(|| DEFAULT_GLOBAL_SHORTCUT.to_string())
}

fn toggle_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let visible = window.is_visible().unwrap_or(false);
        let focused = window.is_focused().unwrap_or(false);
        if visible && focused {
            let _ = window.hide();
        } else {
            let _ = window.show();
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
    }
}

fn apply_global_shortcut(app: &AppHandle, shortcut: &str) -> Result<(), String> {
    let manager = app.global_shortcut();
    let _ = manager.unregister_all();
    if shortcut.is_empty() || shortcut.eq_ignore_ascii_case("off") {
        return Ok(());
    }
    let parsed: Shortcut = shortcut.parse().map_err(|e| format!("{e:?}"))?;
    manager
        .on_shortcut(parsed, |app_handle, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                toggle_main_window(app_handle);
            }
        })
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn load_state_json(app: AppHandle) -> Result<Option<String>, String> {
    let path = state_file_path(&app)?;
    if !path.exists() {
        return Ok(None);
    }
    fs::read_to_string(&path).map(Some).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_state_json(app: AppHandle, payload: String) -> Result<(), String> {
    if payload.len() > MAX_STATE_BYTES {
        return Err("state payload too large".into());
    }
    // 只接受合法 JSON，避免写入半截数据导致下次启动解析失败
    serde_json::from_str::<serde_json::Value>(&payload).map_err(|e| e.to_string())?;

    let path = state_file_path(&app)?;
    let tmp_path = path.with_extension("json.tmp");
    // NOTE: 先写临时文件再原子替换，断电或崩溃时不会留下损坏的状态文件
    fs::write(&tmp_path, payload.as_bytes()).map_err(|e| e.to_string())?;
    fs::rename(&tmp_path, &path).map_err(|e| e.to_string())?;
    Ok(())
}

/// NOTE: 必须是 async 命令——Windows 上在同步命令里创建 WebView 窗口会死锁主线程
#[tauri::command]
async fn open_receipt_window(app: AppHandle, id: String, x: f64, y: f64, pinned: bool) -> Result<(), String> {
    if !is_valid_receipt_id(&id) {
        return Err("invalid receipt id".into());
    }
    let label = format!("{RECEIPT_WINDOW_PREFIX}{id}");
    if app.get_webview_window(&label).is_some() {
        return Ok(());
    }

    // 窗口先隐藏创建，前端按内容测好尺寸后自行 show，避免闪烁
    WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html".into()))
        .title("Receipt Note")
        .inner_size(300.0, 360.0)
        .position(x, y)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .skip_taskbar(true)
        .always_on_top(pinned)
        .focused(false)
        .visible(false)
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn close_orphan_receipt_windows(app: AppHandle, active_ids: Vec<String>) -> Result<(), String> {
    for (label, window) in app.webview_windows() {
        if let Some(id) = label.strip_prefix(RECEIPT_WINDOW_PREFIX) {
            if !active_ids.iter().any(|active| active == id) {
                let _ = window.destroy();
            }
        }
    }
    Ok(())
}

#[tauri::command]
fn set_autostart_enabled(app: AppHandle, enabled: bool) -> Result<(), String> {
    let autolaunch = app.autolaunch();
    if enabled {
        autolaunch.enable().map_err(|e| e.to_string())
    } else {
        autolaunch.disable().map_err(|e| e.to_string())
    }
}

#[tauri::command]
fn set_global_shortcut(app: AppHandle, shortcut: String) -> Result<(), String> {
    apply_global_shortcut(&app, &shortcut)
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn set_all_receipt_windows_visible(app: &AppHandle, visible: bool) {
    for (label, window) in app.webview_windows() {
        if label.starts_with(RECEIPT_WINDOW_PREFIX) {
            if visible {
                let _ = window.show();
            } else {
                let _ = window.hide();
            }
        }
    }
}

fn center_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = window.center();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            load_state_json,
            save_state_json,
            open_receipt_window,
            close_orphan_receipt_windows,
            set_autostart_enabled,
            set_global_shortcut
        ])
        .on_window_event(|window, event| {
            // 关闭打印机只是收起到托盘，桌面上的小票继续保留
            if window.label() == MAIN_WINDOW_LABEL {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .setup(|app| {
            // 启动时按用户配置注册全局快捷键，被占用时不阻断启动
            let saved_shortcut = read_saved_shortcut(app.handle());
            let _ = apply_global_shortcut(app.handle(), &saved_shortcut);

            let show_item = MenuItemBuilder::with_id("show", "显示打印机").build(app)?;
            let center_item = MenuItemBuilder::with_id("center", "重置打印机位置").build(app)?;
            let show_notes_item = MenuItemBuilder::with_id("show-notes", "显示全部桌面小票").build(app)?;
            let hide_notes_item = MenuItemBuilder::with_id("hide-notes", "隐藏全部小票（专注）").build(app)?;
            let quit_item = MenuItemBuilder::with_id("quit", "退出 Receipt Note").build(app)?;
            let menu = MenuBuilder::new(app)
                .item(&show_item)
                .item(&center_item)
                .separator()
                .item(&show_notes_item)
                .item(&hide_notes_item)
                .separator()
                .item(&quit_item)
                .build()?;

            let mut tray = TrayIconBuilder::with_id("main-tray")
                .tooltip("Receipt Note Lite")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show" => show_main_window(app),
                    "center" => center_main_window(app),
                    "show-notes" => set_all_receipt_windows_visible(app, true),
                    "hide-notes" => set_all_receipt_windows_visible(app, false),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Receipt Note Lite");
}
