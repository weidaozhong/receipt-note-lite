// 发布版不弹出控制台窗口
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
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
const IMAGE_PREVIEW_LABEL: &str = "image-preview";
/// 开机自启时传入的静默启动参数，命中时仅驻留系统托盘，不弹出主打印机窗口
const AUTOSTART_ARG: &str = "--autostart";
/// 主动执行一键更新后写入的一次性标记：重启后强制显示主窗口，防止沿用开机自启的 --autostart 参数
const FORCE_SHOW_FLAG_FILE: &str = "show-on-next-launch.flag";
const LOCAL_IMG_PREFIX: &str = "local-img://";
const DEFAULT_TOGGLE_PRINTER: &str = "Ctrl+Space";
const DEFAULT_TOGGLE_ALL_NOTES: &str = "Ctrl+Left";
const RELEASES_PAGE_URL: &str = "https://github.com/weidaozhong/receipt-note-lite/releases/latest";
/// 单份状态文件上限，兼容历史内联图片并防止异常数据写满磁盘
const MAX_STATE_BYTES: usize = 32 * 1024 * 1024;
/// 单张小票图片文件上限（原图无损落盘）
const MAX_SINGLE_IMAGE_BYTES: usize = 24 * 1024 * 1024;
/// 单张导出 PNG 文件大小上限
const MAX_EXPORT_PNG_BYTES: usize = 32 * 1024 * 1024;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PreviewImagePayload {
    images: Vec<String>,
    index: usize,
}

static ALL_NOTES_HIDDEN: AtomicBool = AtomicBool::new(false);
/// 记录最近一次成功的更新源索引，下载安装包时优先命中同一畅通线路
static PREFERRED_UPDATE_ROUTE: AtomicUsize = AtomicUsize::new(0);
/// 当前在大图预览窗中展示的图片列表与索引（local-img:// 或 data:image/...）
static PREVIEW_IMAGE_STATE: Mutex<Option<PreviewImagePayload>> = Mutex::new(None);
/// 堆叠模式下允许可见的小票窗口 ID 集合（顶层纸叠承载窗 + 已单张抽出的桌面窗；None 表示平铺全显示）
static STACK_VISIBLE_IDS: Mutex<Option<Vec<String>>> = Mutex::new(None);

/// 海内外多线路签名更新源：优先命中实时性最高的节点，单源旧缓存或超时时自动顺延核验其余线路
const UPDATE_ROUTES: &[&str] = &[
    "https://cdn.jsdelivr.net/gh/weidaozhong/receipt-note-lite@release-cdn/latest-cdn.json",
    "https://testingcf.jsdelivr.net/gh/weidaozhong/receipt-note-lite@release-cdn/latest-cf.json",
    "https://fastly.jsdelivr.net/gh/weidaozhong/receipt-note-lite@release-cdn/latest-fastly.json",
    "https://gcore.jsdelivr.net/gh/weidaozhong/receipt-note-lite@release-cdn/latest-gcore.json",
    "https://github.com/weidaozhong/receipt-note-lite/releases/latest/download/latest.json",
];

/// 状态文件位于系统分配的应用数据目录（%APPDATA%\com.receiptnote.lite）
fn state_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(STATE_FILE_NAME))
}

fn force_show_flag_path(app: &AppHandle) -> Option<PathBuf> {
    let dir = app.path().app_data_dir().ok()?;
    let _ = fs::create_dir_all(&dir);
    Some(dir.join(FORCE_SHOW_FLAG_FILE))
}

fn mark_force_show_on_next_launch(app: &AppHandle) {
    if let Some(path) = force_show_flag_path(app) {
        let _ = fs::write(path, b"1");
    }
}

fn clear_force_show_on_next_launch(app: &AppHandle) {
    if let Some(path) = force_show_flag_path(app) {
        let _ = fs::remove_file(path);
    }
}

fn consume_force_show_on_next_launch(app: &AppHandle) -> bool {
    let Some(path) = force_show_flag_path(app) else {
        return false;
    };
    if path.exists() {
        let _ = fs::remove_file(path);
        return true;
    }
    false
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
    let visible_ids = STACK_VISIBLE_IDS.lock().ok().and_then(|slot| slot.clone());
    for (label, window) in app.webview_windows() {
        if let Some(id) = label.strip_prefix(RECEIPT_WINDOW_PREFIX) {
            if visible {
                let allowed = visible_ids
                    .as_ref()
                    .map_or(true, |ids| ids.iter().any(|allowed_id| allowed_id == id));
                if allowed {
                    let _ = window.show();
                } else {
                    let _ = window.hide();
                }
            } else {
                let _ = window.hide();
            }
        }
    }
}

fn raise_all_receipt_windows(app: &AppHandle) {
    ALL_NOTES_HIDDEN.store(false, Ordering::Relaxed);
    let visible_ids = STACK_VISIBLE_IDS.lock().ok().and_then(|slot| slot.clone());
    for (label, window) in app.webview_windows() {
        if let Some(id) = label.strip_prefix(RECEIPT_WINDOW_PREFIX) {
            let allowed = visible_ids
                .as_ref()
                .map_or(true, |ids| ids.iter().any(|allowed_id| allowed_id == id));
            if allowed {
                let _ = window.show();
                let _ = window.set_focus();
            } else {
                let _ = window.hide();
            }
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

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReceiptWindowTarget {
    id: String,
    x: f64,
    y: f64,
}

/// 同步桌面小票堆叠状态：
/// - 堆叠态（visible_ids = Some）：仅保留顶层纸叠承载窗与已单张抽出的窗口可见并定位，其余底层窗口静默隐藏
/// - 展开态（visible_ids = None）：先将各窗口定位回各自原位再统一显示，杜绝展开瞬间的闪跳
#[tauri::command]
fn sync_stack_windows(
    app: AppHandle,
    visible_ids: Option<Vec<String>>,
    positions: Option<Vec<ReceiptWindowTarget>>,
    focus_id: Option<String>,
) -> Result<(), String> {
    let valid_visible = visible_ids.map(|ids| {
        ids.into_iter()
            .filter(|id| is_valid_receipt_id(id))
            .collect::<Vec<_>>()
    });
    if let Ok(mut slot) = STACK_VISIBLE_IDS.lock() {
        *slot = valid_visible.clone();
    }

    if let Some(targets) = positions {
        for target in targets {
            if !is_valid_receipt_id(&target.id) {
                continue;
            }
            let label = format!("{RECEIPT_WINDOW_PREFIX}{}", target.id);
            if let Some(win) = app.get_webview_window(&label) {
                let (safe_x, safe_y) = clamp_to_visible_monitors(&app, target.x, target.y);
                let _ = win.set_position(tauri::LogicalPosition::new(safe_x, safe_y));
            }
        }
    }

    if ALL_NOTES_HIDDEN.load(Ordering::Relaxed) {
        return Ok(());
    }

    match valid_visible {
        Some(ref allowed) => {
            for (label, win) in app.webview_windows() {
                if let Some(id) = label.strip_prefix(RECEIPT_WINDOW_PREFIX) {
                    if allowed.iter().any(|a| a == id) {
                        let _ = win.show();
                    } else {
                        let _ = win.hide();
                    }
                }
            }
        }
        None => {
            for (label, win) in app.webview_windows() {
                if label.starts_with(RECEIPT_WINDOW_PREFIX) {
                    let _ = win.show();
                }
            }
        }
    }

    if let Some(fid) = focus_id.filter(|id| is_valid_receipt_id(id)) {
        let focus_label = format!("{RECEIPT_WINDOW_PREFIX}{fid}");
        if let Some(win) = app.get_webview_window(&focus_label) {
            let _ = win.set_focus();
        }
    }
    Ok(())
}

#[tauri::command]
fn focus_receipt_window(app: AppHandle, id: String) {
    if !is_valid_receipt_id(&id) {
        return;
    }
    let visible_ids = STACK_VISIBLE_IDS.lock().ok().and_then(|slot| slot.clone());
    let target_id = match visible_ids {
        Some(ref ids) if !ids.is_empty() && !ids.iter().any(|allowed| allowed == &id) => ids[0].clone(),
        _ => id,
    };
    let label = format!("{RECEIPT_WINDOW_PREFIX}{target_id}");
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

/// 通过海内外多线路签名更新源检查最新版本：若某节点因旧缓存返回「无更新」，继续核验其余节点避免误报最新
#[tauri::command]
async fn check_for_update(app: AppHandle) -> Result<Option<UpdateInfoPayload>, String> {
    let mut last_err = String::from("no update routes configured");
    let mut saw_up_to_date = false;

    for idx in ordered_update_route_indices() {
        let route_url = UPDATE_ROUTES[idx];
        let updater = match build_route_updater(&app, route_url, 6) {
            Ok(u) => u,
            Err(err) => {
                last_err = err;
                continue;
            }
        };

        match updater.check().await {
            Ok(Some(item)) => {
                PREFERRED_UPDATE_ROUTE.store(idx, Ordering::Relaxed);
                return Ok(Some(UpdateInfoPayload {
                    version: item.version,
                    body: item.body,
                }));
            }
            Ok(None) => {
                saw_up_to_date = true;
            }
            Err(err) => {
                last_err = err.to_string();
            }
        }
    }

    if saw_up_to_date {
        Ok(None)
    } else {
        Err(last_err)
    }
}

/// 按可用线路下载并校验 Ed25519 签名，失败或遇旧缓存自动切换备用节点，成功后静默安装并重启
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
            Ok(None) => continue,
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
                    // Windows NSIS 静默安装器可能在 download_and_install 返回前接管退出并拉起新版本，提前落盘一次性显示标记
                    mark_force_show_on_next_launch(&app_for_finish);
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
                mark_force_show_on_next_launch(&app);
                app.restart();
            }
            Err(err) => {
                clear_force_show_on_next_launch(&app);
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

/// 图片独立存储目录（%APPDATA%\com.receiptnote.lite\images），避免多张图片撑大状态 JSON
fn images_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("images");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn is_safe_image_filename(name: &str) -> bool {
    if !name.starts_with("img-") || name.len() > 64 || name.contains("..") {
        return false;
    }
    let valid_ext =
        name.ends_with(".webp") || name.ends_with(".png") || name.ends_with(".jpg") || name.ends_with(".gif");
    valid_ext && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.')
}

fn fnv1a_64(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for &b in bytes {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    hash
}

fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity(input.len() * 3 / 4);
    let mut buf: u32 = 0;
    let mut bits: u8 = 0;

    for byte in input.bytes() {
        let val = match byte {
            b'A'..=b'Z' => byte - b'A',
            b'a'..=b'z' => byte - b'a' + 26,
            b'0'..=b'9' => byte - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            b'=' => break,
            b' ' | b'\n' | b'\r' | b'\t' => continue,
            _ => return Err("invalid base64 character".into()),
        };
        buf = (buf << 6) | (val as u32);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xff) as u8);
        }
    }
    Ok(out)
}

fn encode_base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    let mut i = 0;
    while i < bytes.len() {
        let b0 = bytes[i] as u32;
        let b1 = if i + 1 < bytes.len() { bytes[i + 1] as u32 } else { 0 };
        let b2 = if i + 2 < bytes.len() { bytes[i + 2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;

        out.push(TABLE[((triple >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3f) as usize] as char);
        if i + 1 < bytes.len() {
            out.push(TABLE[((triple >> 6) & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
        if i + 2 < bytes.len() {
            out.push(TABLE[(triple & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
        i += 3;
    }
    out
}

/// 将单张 data URL 图片按内容哈希落盘到独立文件，返回轻量引用 local-img://...
#[tauri::command]
fn save_receipt_image(app: AppHandle, data_url: String) -> Result<String, String> {
    if data_url.starts_with(LOCAL_IMG_PREFIX) {
        let name = &data_url[LOCAL_IMG_PREFIX.len()..];
        if is_safe_image_filename(name) {
            return Ok(data_url);
        }
        return Err("invalid image ref".into());
    }
    let Some((header, b64)) = data_url.split_once(";base64,") else {
        return Err("invalid data url".into());
    };
    let ext = match header {
        "data:image/webp" => "webp",
        "data:image/png" => "png",
        "data:image/jpeg" | "data:image/jpg" => "jpg",
        "data:image/gif" => "gif",
        _ => return Err("unsupported image mime".into()),
    };
    let bytes = decode_base64(b64)?;
    if bytes.is_empty() || bytes.len() > MAX_SINGLE_IMAGE_BYTES {
        return Err("invalid image size".into());
    }

    let filename = format!("img-{:016x}-{}.{}", fnv1a_64(&bytes), bytes.len(), ext);
    let path = images_dir(&app)?.join(&filename);
    if !path.exists() {
        let tmp = path.with_extension("tmp");
        fs::write(&tmp, &bytes).map_err(|e| e.to_string())?;
        fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    }
    Ok(format!("{LOCAL_IMG_PREFIX}{filename}"))
}

/// 读取独立落盘的小票图片并转为 data URL 供前端渲染与高清导出
#[tauri::command]
fn read_receipt_image(app: AppHandle, image_ref: String) -> Result<String, String> {
    let Some(name) = image_ref.strip_prefix(LOCAL_IMG_PREFIX) else {
        return Err("invalid image ref prefix".into());
    };
    if !is_safe_image_filename(name) {
        return Err("invalid image filename".into());
    }
    let path = images_dir(&app)?.join(name);
    let bytes = fs::read(&path).map_err(|e| e.to_string())?;
    let mime = if name.ends_with(".webp") {
        "image/webp"
    } else if name.ends_with(".png") {
        "image/png"
    } else if name.ends_with(".gif") {
        "image/gif"
    } else {
        "image/jpeg"
    };
    Ok(format!("data:{mime};base64,{}", encode_base64(&bytes)))
}

/// 清理已被删除小票遗留的孤立图片文件，释放本地存储
#[tauri::command]
fn cleanup_unused_images(app: AppHandle, referenced: Vec<String>) -> Result<(), String> {
    let keep: Vec<&str> = referenced
        .iter()
        .filter_map(|item| item.strip_prefix(LOCAL_IMG_PREFIX))
        .filter(|name| is_safe_image_filename(name))
        .collect();
    let dir = images_dir(&app)?;
    let Ok(entries) = fs::read_dir(&dir) else {
        return Ok(());
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if is_safe_image_filename(name) && !keep.iter().any(|k| *k == name) {
            let _ = fs::remove_file(path);
        }
    }
    Ok(())
}

/// 打开独立高清大图预览窗口，支持单图及同票多图连续切换、原图缩放与复制/导出
#[tauri::command]
async fn open_image_preview_window(
    app: AppHandle,
    src: String,
    images: Option<Vec<String>>,
    index: Option<usize>,
) -> Result<(), String> {
    let list = match images {
        Some(items) if !items.is_empty() => items,
        _ => vec![src],
    };
    let safe_index = index.unwrap_or(0).min(list.len().saturating_sub(1));
    if let Ok(mut slot) = PREVIEW_IMAGE_STATE.lock() {
        *slot = Some(PreviewImagePayload {
            images: list,
            index: safe_index,
        });
    }
    if let Some(win) = app.get_webview_window(IMAGE_PREVIEW_LABEL) {
        let _ = win.emit("preview-image-changed", ());
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        return Ok(());
    }

    WebviewWindowBuilder::new(&app, IMAGE_PREVIEW_LABEL, WebviewUrl::App("index.html".into()))
        .title("图片预览 - Receipt Note Lite")
        .inner_size(780.0, 580.0)
        .center()
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(true)
        .maximizable(false)
        .minimizable(false)
        .always_on_top(true)
        .visible(false)
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// 按原图比例自适应调整独立预览窗尺寸并居中显示（上限为屏幕可用区域的 86%，杜绝裁剪与过小）
#[tauri::command]
fn fit_image_preview_window(app: AppHandle, img_width: f64, img_height: f64) -> Result<(), String> {
    let Some(window) = app.get_webview_window(IMAGE_PREVIEW_LABEL) else {
        return Ok(());
    };
    let (m_left, m_top, m_right, m_bottom) =
        find_window_monitor(&app, &window).unwrap_or((0.0, 0.0, 1280.0, 800.0));
    let avail_w = (m_right - m_left).max(600.0);
    let avail_h = (m_bottom - m_top).max(500.0);

    let max_w = (avail_w * 0.86).max(520.0);
    let max_h = (avail_h * 0.86).max(440.0);
    let chrome_w = 24.0;
    let chrome_h = 68.0;
    let vp_max_w = (max_w - chrome_w).max(320.0);
    let vp_max_h = (max_h - chrome_h).max(260.0);

    let safe_w = if img_width.is_finite() { img_width.max(1.0) } else { 780.0 };
    let safe_h = if img_height.is_finite() { img_height.max(1.0) } else { 580.0 };
    let fit_scale = (vp_max_w / safe_w).min(vp_max_h / safe_h).min(1.0);

    let win_w = (safe_w * fit_scale + chrome_w).clamp(520.0, max_w).ceil();
    let win_h = (safe_h * fit_scale + chrome_h).clamp(400.0, max_h).ceil();
    let next_x = (m_left + (avail_w - win_w) / 2.0).round();
    let next_y = (m_top + (avail_h - win_h) / 2.0).round();

    let _ = window.set_size(tauri::LogicalSize::new(win_w, win_h));
    let _ = window.set_position(tauri::LogicalPosition::new(next_x, next_y));
    let _ = window.show();
    let _ = window.set_focus();
    Ok(())
}

#[tauri::command]
fn get_preview_image() -> Option<PreviewImagePayload> {
    PREVIEW_IMAGE_STATE.lock().ok().and_then(|slot| slot.clone())
}

/// 获取指定窗口所在显示器的逻辑边界（left, top, right, bottom）
fn find_window_monitor(app: &AppHandle, window: &tauri::WebviewWindow) -> Option<(f64, f64, f64, f64)> {
    let monitor = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| app.primary_monitor().ok().flatten())?;
    let scale = monitor.scale_factor();
    let pos = monitor.position();
    let size = monitor.size();
    let left = pos.x as f64 / scale;
    let top = pos.y as f64 / scale;
    let right = left + size.width as f64 / scale;
    let bottom = top + size.height as f64 / scale;
    Some((left, top, right, bottom))
}

/// 判断主打印机窗口是否靠近显示器右边缘：靠近右侧时，设置面板与长小票子窗口自动改为向左侧展开
#[tauri::command]
fn get_main_window_side_preference(app: AppHandle, body_width: f64) -> bool {
    let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) else {
        return false;
    };
    let (Ok(pos), Ok(scale)) = (window.outer_position(), window.scale_factor()) else {
        return false;
    };
    let Some((m_left, _m_top, m_right, _m_bottom)) = find_window_monitor(&app, &window) else {
        return false;
    };
    let win_x = pos.x as f64 / scale;
    let space_right = m_right - (win_x + body_width);
    let space_left = win_x - m_left;
    space_right < 350.0 && space_left > space_right
}

/// 智能调整主窗口尺寸：支持右边缘锚定（向左展开时打印机机身纹丝不动）并防止任意方向越出显示器边界
#[tauri::command]
fn resize_main_window_smart(
    app: AppHandle,
    width: f64,
    height: f64,
    anchor_right: bool,
) -> Result<(), String> {
    let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) else {
        return Ok(());
    };
    let new_w = width.max(80.0);
    let new_h = height.max(60.0);

    if let (Ok(pos), Ok(size), Ok(scale), Some((m_left, m_top, m_right, m_bottom))) = (
        window.outer_position(),
        window.outer_size(),
        window.scale_factor(),
        find_window_monitor(&app, &window),
    ) {
        let cur_x = pos.x as f64 / scale;
        let cur_y = pos.y as f64 / scale;
        let cur_w = size.width as f64 / scale;

        let desired_x = if anchor_right {
            cur_x + (cur_w - new_w)
        } else {
            cur_x
        };
        let max_x = (m_right - new_w - 6.0).max(m_left + 6.0);
        let next_x = desired_x.clamp(m_left + 6.0, max_x);

        let max_y = (m_bottom - new_h - 6.0).max(m_top + 6.0);
        let next_y = if cur_y + new_h > m_bottom - 6.0 {
            cur_y.clamp(m_top + 6.0, max_y)
        } else {
            cur_y
        };

        let moved = (next_x - cur_x).abs() > 0.5 || (next_y - cur_y).abs() > 0.5;
        if moved && new_w > cur_w {
            let _ = window.set_position(tauri::LogicalPosition::new(next_x, next_y));
        }
        window
            .set_size(tauri::LogicalSize::new(new_w, new_h))
            .map_err(|e| e.to_string())?;
        if moved && new_w <= cur_w {
            let _ = window.set_position(tauri::LogicalPosition::new(next_x, next_y));
        }
        return Ok(());
    }

    window
        .set_size(tauri::LogicalSize::new(new_w, new_h))
        .map_err(|e| e.to_string())?;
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

/// 判断启动参数中是否包含开机静默启动标记
fn has_autostart_arg<I, S>(args: I) -> bool
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    args.into_iter()
        .any(|arg| arg.as_ref().trim() == AUTOSTART_ARG)
}

fn main() {
    let launched_by_autostart = has_autostart_arg(std::env::args().skip(1));

    tauri::Builder::default()
        // 单实例保护需最先注册：用户再次双击桌面图标时直接唤出已在托盘运行的打印机；
        // 若被系统重复以 --autostart 拉起，则保持静默不弹窗
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if !has_autostart_arg(args.iter().skip(1)) {
                show_main_window(app);
            }
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![AUTOSTART_ARG]),
        ))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            load_state_json,
            save_state_json,
            save_receipt_image,
            read_receipt_image,
            cleanup_unused_images,
            open_image_preview_window,
            fit_image_preview_window,
            get_preview_image,
            get_main_window_side_preference,
            resize_main_window_smart,
            open_receipt_window,
            close_orphan_receipt_windows,
            sync_stack_windows,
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
        .setup(move |app| {
            // 仅发布版管理开机自启注册表，避免本地 tauri dev 覆盖已安装正式版的自启路径：
            // 首次安装启动时默认开启开机静默自启；老用户升级后若已开启自启，则刷新一次注册表以补齐 --autostart 参数
            #[cfg(not(debug_assertions))]
            {
                let is_first_launch = state_file_path(app.handle())
                    .map(|path| !path.exists())
                    .unwrap_or(false);
                let autolaunch = app.autolaunch();
                if is_first_launch || autolaunch.is_enabled().unwrap_or(false) {
                    let _ = autolaunch.enable();
                }
            }

            let (toggle_printer, toggle_all_notes) = read_saved_global_shortcuts(app.handle());
            let _ = apply_global_shortcuts(app.handle(), &toggle_printer, &toggle_all_notes);

            // 手动启动或更新重启时立即显示主打印机窗口；开机自启带 --autostart 时保持隐藏驻留托盘
            let force_show = consume_force_show_on_next_launch(app.handle());
            if !launched_by_autostart || force_show {
                if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            }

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

            let tray_tooltip = format!("Receipt Note Lite v{}", app.package_info().version);
            let mut tray = TrayIconBuilder::with_id("main-tray")
                .tooltip(&tray_tooltip)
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
