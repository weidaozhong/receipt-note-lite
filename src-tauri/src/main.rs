// 发布版不弹出控制台窗口
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::time::Duration;

use serde::Serialize;
use tauri::{
    menu::{MenuBuilder, MenuItemBuilder},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use tauri_plugin_updater::UpdaterExt;
use url::Url;

const STATE_FILE_NAME: &str = "receipt-state.json";
const RECEIPT_WINDOW_PREFIX: &str = "receipt-";
const MAIN_WINDOW_LABEL: &str = "main";
const DEFAULT_TOGGLE_PRINTER: &str = "Ctrl+Space";
const DEFAULT_TOGGLE_ALL_NOTES: &str = "Ctrl+Left";
const RELEASES_PAGE_URL: &str = "https://github.com/weidaozhong/receipt-note-lite/releases/latest";
/// 单份状态文件上限，防止异常数据把磁盘写满
const MAX_STATE_BYTES: usize = 8 * 1024 * 1024;
/// 单张导出 PNG 文件大小上限
const MAX_EXPORT_PNG_BYTES: usize = 16 * 1024 * 1024;

static ALL_NOTES_HIDDEN: AtomicBool = AtomicBool::new(false);
/// 记录最近一次成功的更新源索引，下载安装包时优先命中同一畅通线路
static PREFERRED_UPDATE_ROUTE: AtomicUsize = AtomicUsize::new(0);

/// 海内外多线路签名更新源：每个清单内的安装包下载地址均指向同源域名，避免「查到版本却下不动」
const UPDATE_ROUTES: &[&str] = &[
    "https://fastly.jsdelivr.net/gh/weidaozhong/receipt-note-lite@release-cdn/latest-fastly.json",
    "https://cdn.jsdelivr.net/gh/weidaozhong/receipt-note-lite@release-cdn/latest-cdn.json",
    "https://gcore.jsdelivr.net/gh/weidaozhong/receipt-note-lite@release-cdn/latest-gcore.json",
    "https://testingcf.jsdelivr.net/gh/weidaozhong/receipt-note-lite@release-cdn/latest-cf.json",
    "https://github.com/weidaozhong/receipt-note-lite/releases/latest/download/latest.json",
];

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

fn read_state_value(app: &AppHandle) -> Option<serde_json::Value> {
    let path = state_file_path(app).ok()?;
    let raw = fs::read_to_string(path).ok()?;
    serde_json::from_str::<serde_json::Value>(&raw).ok()
}

/// 从本地持久化文件中读取上次保存的两个全局快捷键（兼容旧版单一 globalShortcut 字段）
fn read_saved_global_shortcuts(app: &AppHandle) -> (String, String) {
    let defaults = (
        DEFAULT_TOGGLE_PRINTER.to_string(),
        DEFAULT_TOGGLE_ALL_NOTES.to_string(),
    );
    let Some(json) = read_state_value(app) else {
        return defaults;
    };
    let Some(settings) = json.get("settings") else {
        return defaults;
    };

    let legacy_toggle = settings
        .get("globalShortcut")
        .and_then(|v| v.as_str())
        .map(|s| if s.eq_ignore_ascii_case("off") { "" } else { s });

    let shortcuts = settings.get("shortcuts");
    let toggle_printer = shortcuts
        .and_then(|s| s.get("togglePrinter"))
        .and_then(|v| v.as_str())
        .or(legacy_toggle)
        .unwrap_or(DEFAULT_TOGGLE_PRINTER)
        .to_string();

    let toggle_all_notes = shortcuts
        .and_then(|s| s.get("toggleAllNotes"))
        .and_then(|v| v.as_str())
        .unwrap_or(DEFAULT_TOGGLE_ALL_NOTES)
        .to_string();

    (toggle_printer, toggle_all_notes)
}

fn should_exit_on_close(app: &AppHandle) -> bool {
    read_state_value(app)
        .and_then(|json| {
            json.get("settings")
                .and_then(|s| s.get("closeAction"))
                .and_then(|v| v.as_str())
                .map(|s| s == "exit")
        })
        .unwrap_or(false)
}

/// 校验小票坐标是否落在任一当前已连接显示器的可见区域内；拔掉副屏导致越界时自动拉回主屏
fn clamp_to_visible_monitors(app: &AppHandle, x: f64, y: f64) -> (f64, f64) {
    let Ok(monitors) = app.available_monitors() else {
        return (x, y);
    };
    if monitors.is_empty() {
        return (x, y);
    }

    for monitor in &monitors {
        let scale = monitor.scale_factor();
        let pos = monitor.position();
        let size = monitor.size();
        let left = pos.x as f64 / scale;
        let top = pos.y as f64 / scale;
        let right = left + size.width as f64 / scale;
        let bottom = top + size.height as f64 / scale;

        if x >= left - 40.0 && x <= right - 80.0 && y >= top - 20.0 && y <= bottom - 80.0 {
            return (x, y);
        }
    }

    let primary = app
        .primary_monitor()
        .ok()
        .flatten()
        .or_else(|| monitors.into_iter().next());

    if let Some(monitor) = primary {
        let scale = monitor.scale_factor();
        let pos = monitor.position();
        let size = monitor.size();
        let left = pos.x as f64 / scale;
        let top = pos.y as f64 / scale;
        let width = size.width as f64 / scale;
        let height = size.height as f64 / scale;
        let clamped_x = x.clamp(left + 40.0, (left + width - 320.0).max(left + 40.0));
        let clamped_y = y.clamp(top + 40.0, (top + height - 320.0).max(top + 40.0));
        return (clamped_x, clamped_y);
    }

    (x, y)
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        // 拔掉外接副屏导致主窗口越界时，自动拉回当前可见显示器内
        if let (Ok(pos), Ok(scale)) = (window.outer_position(), window.scale_factor()) {
            let lx = pos.x as f64 / scale;
            let ly = pos.y as f64 / scale;
            let (safe_x, safe_y) = clamp_to_visible_monitors(app, lx, ly);
            if (safe_x - lx).abs() > 1.0 || (safe_y - ly).abs() > 1.0 {
                let _ = window.set_position(tauri::LogicalPosition::new(safe_x, safe_y));
            }
        }
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        // 通知前端自动切到「新建」并把光标放进正文输入框，按完 Ctrl+Space 直接就能打字
        let _ = window.emit("printer-summoned", ());
    }
}

fn toggle_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let visible = window.is_visible().unwrap_or(false);
        let minimized = window.is_minimized().unwrap_or(false);
        let focused = window.is_focused().unwrap_or(false);
        if visible && !minimized && focused {
            let _ = window.hide();
        } else {
            show_main_window(app);
        }
    }
}

fn set_all_receipt_windows_visible(app: &AppHandle, visible: bool) {
    ALL_NOTES_HIDDEN.store(!visible, Ordering::Relaxed);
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

fn raise_all_receipt_windows(app: &AppHandle) {
    ALL_NOTES_HIDDEN.store(false, Ordering::Relaxed);
    for (label, window) in app.webview_windows() {
        if label.starts_with(RECEIPT_WINDOW_PREFIX) {
            let _ = window.show();
            let _ = window.set_focus();
        }
    }
}

fn toggle_all_receipt_windows(app: &AppHandle) {
    let currently_hidden = ALL_NOTES_HIDDEN.load(Ordering::Relaxed);
    set_all_receipt_windows_visible(app, currently_hidden);
}

/// 将前端规范化方向键名（Left/Right/Up/Down）转换为 Tauri global-shortcut 解析所需的 Arrow* 键名
fn normalize_shortcut_for_tauri(raw: &str) -> String {
    raw.split('+')
        .map(|part| {
            let token = part.trim();
            match token.to_ascii_lowercase().as_str() {
                "left" => "ArrowLeft".to_string(),
                "right" => "ArrowRight".to_string(),
                "up" => "ArrowUp".to_string(),
                "down" => "ArrowDown".to_string(),
                _ => token.to_string(),
            }
        })
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("+")
}

fn apply_global_shortcuts(
    app: &AppHandle,
    toggle_printer: &str,
    toggle_all_notes: &str,
) -> Result<(), String> {
    let manager = app.global_shortcut();
    let _ = manager.unregister_all();
    let mut errors: Vec<String> = Vec::new();

    if !toggle_printer.trim().is_empty() && !toggle_printer.eq_ignore_ascii_case("off") {
        let normalized = normalize_shortcut_for_tauri(toggle_printer);
        match normalized.parse::<Shortcut>() {
            Ok(parsed) => {
                if let Err(err) = manager.on_shortcut(parsed, |app_handle, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        toggle_main_window(app_handle);
                    }
                }) {
                    errors.push(err.to_string());
                }
            }
            Err(err) => errors.push(format!("{err:?}")),
        }
    }

    if !toggle_all_notes.trim().is_empty() && !toggle_all_notes.eq_ignore_ascii_case("off") {
        let normalized = normalize_shortcut_for_tauri(toggle_all_notes);
        match normalized.parse::<Shortcut>() {
            Ok(parsed) => {
                if let Err(err) = manager.on_shortcut(parsed, |app_handle, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        toggle_all_receipt_windows(app_handle);
                    }
                }) {
                    errors.push(err.to_string());
                }
            }
            Err(err) => errors.push(format!("{err:?}")),
        }
    }

    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors.join("; "))
    }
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
    serde_json::from_str::<serde_json::Value>(&payload).map_err(|e| e.to_string())?;

    let path = state_file_path(&app)?;
    let tmp_path = path.with_extension("json.tmp");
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
    // 新撕出小票说明桌面已有可见便签，同步复位全局隐藏标记，避免下次按 Ctrl+Left 需要连按两次
    ALL_NOTES_HIDDEN.store(false, Ordering::Relaxed);
    let label = format!("{RECEIPT_WINDOW_PREFIX}{id}");
    if app.get_webview_window(&label).is_some() {
        return Ok(());
    }

    let (safe_x, safe_y) = clamp_to_visible_monitors(&app, x, y);

    WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html".into()))
        .title("Receipt Note")
        .inner_size(300.0, 360.0)
        .position(safe_x, safe_y)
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
fn get_autostart_enabled(app: AppHandle) -> Result<bool, String> {
    app.autolaunch().is_enabled().map_err(|e| e.to_string())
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
fn pause_global_shortcuts(app: AppHandle) -> Result<(), String> {
    app.global_shortcut()
        .unregister_all()
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn sync_global_shortcuts(
    app: AppHandle,
    toggle_printer: String,
    toggle_all_notes: String,
) -> Result<(), String> {
    apply_global_shortcuts(&app, &toggle_printer, &toggle_all_notes)
}

#[tauri::command]
fn focus_receipt_window(app: AppHandle, id: String) {
    if !is_valid_receipt_id(&id) {
        return;
    }
    let label = format!("{RECEIPT_WINDOW_PREFIX}{id}");
    if let Some(window) = app.get_webview_window(&label) {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateInfoPayload {
    version: String,
    body: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateProgressPayload {
    phase: String,
    downloaded: u64,
    total: Option<u64>,
    percent: Option<u8>,
}

#[tauri::command]
fn get_app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

/// 按上次成功线路优先生成遍历顺序，保证海内外均能快速命中可用节点
fn ordered_update_route_indices() -> Vec<usize> {
    let total = UPDATE_ROUTES.len();
    let preferred = PREFERRED_UPDATE_ROUTE.load(Ordering::Relaxed) % total;
    let mut order = Vec::with_capacity(total);
    order.push(preferred);
    for idx in 0..total {
        if idx != preferred {
            order.push(idx);
        }
    }
    order
}

/// 针对单条更新线路构造带超时控制的 Tauri Updater（仍强制校验内置 Ed25519 公钥签名）
fn build_route_updater(
    app: &AppHandle,
    route_url: &str,
    timeout_secs: u64,
) -> Result<tauri_plugin_updater::Updater, String> {
    let parsed = Url::parse(route_url).map_err(|e| e.to_string())?;
    app.updater_builder()
        .endpoints(vec![parsed])
        .map_err(|e| e.to_string())?
        .timeout(Duration::from_secs(timeout_secs))
        .build()
        .map_err(|e| e.to_string())
}

/// 通过海内外多线路签名更新源检查最新版本（单源失败自动无缝切换下一线路）
#[tauri::command]
async fn check_for_update(app: AppHandle) -> Result<Option<UpdateInfoPayload>, String> {
    let mut last_err = String::from("no update routes configured");

    for idx in ordered_update_route_indices() {
        let route_url = UPDATE_ROUTES[idx];
        let updater = match build_route_updater(&app, route_url, 8) {
            Ok(u) => u,
            Err(err) => {
                last_err = err;
                continue;
            }
        };

        match updater.check().await {
            Ok(maybe_update) => {
                PREFERRED_UPDATE_ROUTE.store(idx, Ordering::Relaxed);
                return Ok(maybe_update.map(|item| UpdateInfoPayload {
                    version: item.version,
                    body: item.body,
                }));
            }
            Err(err) => {
                last_err = err.to_string();
            }
        }
    }

    Err(last_err)
}

/// 按可用线路下载并校验 Ed25519 签名，失败自动切换备用节点，成功后静默安装并重启
#[tauri::command]
async fn download_and_install_update(app: AppHandle) -> Result<(), String> {
    let mut last_err = String::from("update download failed");

    for idx in ordered_update_route_indices() {
        let route_url = UPDATE_ROUTES[idx];
        let updater = match build_route_updater(&app, route_url, 60) {
            Ok(u) => u,
            Err(err) => {
                last_err = err;
                continue;
            }
        };

        let update = match updater.check().await {
            Ok(Some(item)) => item,
            Ok(None) => return Ok(()),
            Err(err) => {
                last_err = err.to_string();
                continue;
            }
        };

        let mut downloaded: u64 = 0;
        let app_for_chunk = app.clone();
        let app_for_finish = app.clone();

        let _ = app.emit(
            "update-progress",
            UpdateProgressPayload {
                phase: "downloading".into(),
                downloaded: 0,
                total: None,
                percent: Some(0),
            },
        );

        match update
            .download_and_install(
                move |chunk_length, content_length| {
                    downloaded = downloaded.saturating_add(chunk_length as u64);
                    let percent = content_length
                        .filter(|total| *total > 0)
                        .map(|total| ((downloaded.saturating_mul(100)) / total).min(100) as u8);
                    let _ = app_for_chunk.emit(
                        "update-progress",
                        UpdateProgressPayload {
                            phase: "downloading".into(),
                            downloaded,
                            total: content_length,
                            percent,
                        },
                    );
                },
                move || {
                    let _ = app_for_finish.emit(
                        "update-progress",
                        UpdateProgressPayload {
                            phase: "installing".into(),
                            downloaded,
                            total: None,
                            percent: Some(100),
                        },
                    );
                },
            )
            .await
        {
            Ok(()) => {
                PREFERRED_UPDATE_ROUTE.store(idx, Ordering::Relaxed);
                app.restart();
            }
            Err(err) => {
                last_err = err.to_string();
            }
        }
    }

    Err(last_err)
}

/// 清洗用户建议文件名，剥离路径分隔符与 Windows 非法文件名字符
fn sanitize_png_file_name(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .filter(|c| !matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') && !c.is_control())
        .take(80)
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty() {
        "receipt.png".to_string()
    } else if trimmed.to_ascii_lowercase().ends_with(".png") {
        trimmed.to_string()
    } else {
        format!("{trimmed}.png")
    }
}

/// 弹出 Windows 原生「另存为」系统窗口保存小票 PNG；返回 true 表示已保存，false 表示用户取消
#[tauri::command]
async fn save_png_with_dialog(app: AppHandle, default_name: String, bytes: Vec<u8>) -> Result<bool, String> {
    if bytes.is_empty() || bytes.len() > MAX_EXPORT_PNG_BYTES {
        return Err("invalid png payload size".into());
    }
    let file_name = sanitize_png_file_name(&default_name);
    let selected = app
        .dialog()
        .file()
        .set_file_name(&file_name)
        .add_filter("PNG 图片", &["png"])
        .blocking_save_file();

    let Some(file_path) = selected else {
        return Ok(false);
    };
    let path = file_path
        .into_path()
        .map_err(|err| format!("invalid target path: {err:?}"))?;
    fs::write(&path, &bytes).map_err(|e| e.to_string())?;
    Ok(true)
}

/// 在用户默认系统浏览器中打开固定 GitHub Releases 页面（硬编码地址，杜绝命令注入）
#[tauri::command]
fn open_releases_page() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        Command::new("cmd")
            .args(["/C", "start", "", RELEASES_PAGE_URL])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(RELEASES_PAGE_URL)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(RELEASES_PAGE_URL)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn show_main_printer(app: AppHandle) {
    show_main_window(&app);
}

#[tauri::command]
fn exit_app(app: AppHandle) {
    app.exit(0);
}

fn center_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = window.unminimize();
        let _ = window.center();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn main() {
    tauri::Builder::default()
        // 单实例保护需最先注册：用户再次双击桌面图标时直接唤出已在托盘运行的打印机
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            load_state_json,
            save_state_json,
            open_receipt_window,
            close_orphan_receipt_windows,
            get_autostart_enabled,
            set_autostart_enabled,
            pause_global_shortcuts,
            sync_global_shortcuts,
            focus_receipt_window,
            get_app_version,
            check_for_update,
            download_and_install_update,
            save_png_with_dialog,
            open_releases_page,
            show_main_printer,
            exit_app
        ])
        .on_window_event(|window, event| {
            if window.label() == MAIN_WINDOW_LABEL {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    if should_exit_on_close(window.app_handle()) {
                        window.app_handle().exit(0);
                    } else {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                }
            }
        })
        .setup(|app| {
            let (toggle_printer, toggle_all_notes) = read_saved_global_shortcuts(app.handle());
            let _ = apply_global_shortcuts(app.handle(), &toggle_printer, &toggle_all_notes);

            let show_item = MenuItemBuilder::with_id("show", "显示打印机").build(app)?;
            let center_item = MenuItemBuilder::with_id("center", "重置打印机位置").build(app)?;
            let raise_notes_item = MenuItemBuilder::with_id("raise-notes", "全部小票置前").build(app)?;
            let show_notes_item = MenuItemBuilder::with_id("show-notes", "显示全部桌面小票").build(app)?;
            let hide_notes_item = MenuItemBuilder::with_id("hide-notes", "隐藏全部小票（专注）").build(app)?;
            let quit_item = MenuItemBuilder::with_id("quit", "退出 Receipt Note").build(app)?;
            let menu = MenuBuilder::new(app)
                .item(&show_item)
                .item(&center_item)
                .separator()
                .item(&raise_notes_item)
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
                    "raise-notes" => raise_all_receipt_windows(app),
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
