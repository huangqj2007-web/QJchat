use serde::{Deserialize, Serialize};

#[cfg(all(target_os = "windows", feature = "local-backend"))]
mod backend_windows;
#[cfg(all(target_os = "windows", feature = "local-backend"))]
mod tunnel_windows;

#[cfg(all(target_os = "windows", feature = "local-backend"))]
use backend_windows::BackendManager;
#[cfg(all(target_os = "windows", feature = "local-backend"))]
use tunnel_windows::TunnelManager;

#[cfg(all(target_os = "windows", feature = "local-backend"))]
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager, RunEvent,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeAuthResponse {
    pub status: u16,
    pub body: String,
}

/// Issues a clean non-browser JSON POST (no Origin/Referer/Cookie headers) so Open WebUI 0.14.2+
/// returns a long-lived JWT in the response body instead of rejecting `Origin: http://tauri.localhost`.
#[tauri::command]
async fn native_auth_post(url: String, body: String) -> Result<NativeAuthResponse, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|e| format!("创建 HTTP 客户端失败：{}", e))?;

    let resp = client
        .post(&url)
        .header("Content-Type", "application/json")
        .header("Accept", "application/json")
        .header("User-Agent", "QJchat-Client/1.0")
        .body(body)
        .send()
        .await
        .map_err(|e| format!("网络请求失败：{}", e))?;

    let status = resp.status().as_u16();
    let text = resp.text().await.unwrap_or_default();
    Ok(NativeAuthResponse { status, body: text })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallPrefs {
    #[serde(default)]
    pub auto_setup_local: bool,
}

#[cfg(target_os = "windows")]
#[tauri::command]
fn get_install_prefs(app: tauri::AppHandle) -> InstallPrefs {
    use tauri::Manager;
    if let Ok(dir) = app.path().app_config_dir() {
        let path = dir.join("install-prefs.json");
        if let Ok(raw) = std::fs::read_to_string(path) {
            if let Ok(prefs) = serde_json::from_str::<InstallPrefs>(&raw) {
                return prefs;
            }
        }
    }
    InstallPrefs {
        auto_setup_local: false,
    }
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
fn get_install_prefs() -> InstallPrefs {
    InstallPrefs {
        auto_setup_local: false,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackendConfig {
    pub data_dir: String,
    pub use_cn_mirror: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackendStatus {
    pub supported: bool,
    pub state: String,
    pub stage: String,
    pub port: Option<u16>,
    pub url: Option<String>,
    pub data_dir: String,
    pub use_cn_mirror: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackendLogEvent {
    pub line: String,
    pub stream: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TunnelStatus {
    pub supported: bool,
    pub enabled: bool,
    pub state: String,
    pub stage: String,
    pub tunnel_url: Option<String>,
    pub lan_url: Option<String>,
    pub device_id: String,
    pub read_secret: String,
    pub worker_url: String,
    pub synced_to_worker: bool,
    pub error: Option<String>,
}

#[cfg(all(target_os = "windows", feature = "local-backend"))]
#[tauri::command]
fn get_backend_status(manager: tauri::State<'_, BackendManager>) -> BackendStatus {
    manager.status()
}

#[cfg(not(all(target_os = "windows", feature = "local-backend")))]
#[tauri::command]
fn get_backend_status() -> BackendStatus {
    BackendStatus {
        supported: false,
        state: "stopped".to_string(),
        stage: "不支持".to_string(),
        port: None,
        url: None,
        data_dir: String::new(),
        use_cn_mirror: true,
        error: None,
    }
}

#[cfg(all(target_os = "windows", feature = "local-backend"))]
#[tauri::command]
fn setup_and_start_backend(
    app: tauri::AppHandle,
    manager: tauri::State<'_, BackendManager>,
    data_dir: String,
    use_cn_mirror: bool,
) -> Result<BackendStatus, String> {
    manager.start(&app, data_dir, use_cn_mirror)
}

#[cfg(not(all(target_os = "windows", feature = "local-backend")))]
#[tauri::command]
fn setup_and_start_backend(
    _data_dir: String,
    _use_cn_mirror: bool,
) -> Result<BackendStatus, String> {
    Err("仅 Windows 桌面端支持本地托管后端".to_string())
}

#[cfg(all(target_os = "windows", feature = "local-backend"))]
#[tauri::command]
fn stop_backend(
    app: tauri::AppHandle,
    manager: tauri::State<'_, BackendManager>,
) -> BackendStatus {
    manager.stop(Some(&app))
}

#[cfg(not(all(target_os = "windows", feature = "local-backend")))]
#[tauri::command]
fn stop_backend() -> BackendStatus {
    get_backend_status()
}

#[cfg(all(target_os = "windows", feature = "local-backend"))]
#[tauri::command]
fn restart_backend(
    app: tauri::AppHandle,
    manager: tauri::State<'_, BackendManager>,
) -> Result<BackendStatus, String> {
    let cur = manager.status();
    manager.start(&app, cur.data_dir, cur.use_cn_mirror)
}

#[cfg(not(all(target_os = "windows", feature = "local-backend")))]
#[tauri::command]
fn restart_backend() -> Result<BackendStatus, String> {
    Err("仅 Windows 桌面端支持本地托管后端".to_string())
}

#[cfg(all(target_os = "windows", feature = "local-backend"))]
#[tauri::command]
fn open_data_dir(manager: tauri::State<'_, BackendManager>) -> Result<(), String> {
    manager.open_data_dir()
}

#[cfg(not(all(target_os = "windows", feature = "local-backend")))]
#[tauri::command]
fn open_data_dir() -> Result<(), String> {
    Err("仅 Windows 桌面端支持打开本地数据目录".to_string())
}

#[cfg(all(target_os = "windows", feature = "local-backend"))]
#[tauri::command]
async fn pick_directory(app: tauri::AppHandle) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_title("选择 QJchat 数据目录")
            .blocking_pick_folder()
            .and_then(|fp| fp.into_path().ok())
            .map(|p| p.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| format!("打开目录选择器失败：{}", e))
}

#[cfg(not(all(target_os = "windows", feature = "local-backend")))]
#[tauri::command]
async fn pick_directory() -> Result<Option<String>, String> {
    Ok(None)
}

#[cfg(all(target_os = "windows", feature = "local-backend"))]
#[tauri::command]
fn get_tunnel_status(manager: tauri::State<'_, TunnelManager>) -> TunnelStatus {
    manager.status()
}

#[cfg(not(all(target_os = "windows", feature = "local-backend")))]
#[tauri::command]
fn get_tunnel_status() -> TunnelStatus {
    TunnelStatus {
        supported: false,
        enabled: false,
        state: "stopped".to_string(),
        stage: "不支持".to_string(),
        tunnel_url: None,
        lan_url: None,
        device_id: String::new(),
        read_secret: String::new(),
        worker_url: String::new(),
        synced_to_worker: false,
        error: None,
    }
}

#[cfg(all(target_os = "windows", feature = "local-backend"))]
#[tauri::command]
fn start_tunnel(
    app: tauri::AppHandle,
    backend: tauri::State<'_, BackendManager>,
    tunnel: tauri::State<'_, TunnelManager>,
    port: Option<u16>,
    worker_url: Option<String>,
) -> Result<TunnelStatus, String> {
    let cur = backend.status();
    let target_port = port.or(cur.port).unwrap_or(8080);
    tunnel.start(&app, target_port, cur.data_dir, worker_url)
}

#[cfg(not(all(target_os = "windows", feature = "local-backend")))]
#[tauri::command]
fn start_tunnel(
    _port: Option<u16>,
    _worker_url: Option<String>,
) -> Result<TunnelStatus, String> {
    Err("仅 Windows 桌面端支持 Cloudflare 远程隧道".to_string())
}

#[cfg(all(target_os = "windows", feature = "local-backend"))]
#[tauri::command]
fn stop_tunnel(
    app: tauri::AppHandle,
    tunnel: tauri::State<'_, TunnelManager>,
) -> TunnelStatus {
    tunnel.stop(Some(&app), true)
}

#[cfg(not(all(target_os = "windows", feature = "local-backend")))]
#[tauri::command]
fn stop_tunnel() -> TunnelStatus {
    get_tunnel_status()
}

#[cfg(all(target_os = "windows", feature = "local-backend"))]
#[tauri::command]
fn set_tunnel_worker_url(
    app: tauri::AppHandle,
    tunnel: tauri::State<'_, TunnelManager>,
    worker_url: String,
) -> TunnelStatus {
    tunnel.set_worker_url(&app, worker_url)
}

#[cfg(not(all(target_os = "windows", feature = "local-backend")))]
#[tauri::command]
fn set_tunnel_worker_url(_worker_url: String) -> TunnelStatus {
    get_tunnel_status()
}

#[cfg(all(target_os = "windows", feature = "local-backend"))]
fn setup_windows_tray(app: &tauri::App) -> tauri::Result<()> {
    let show_item = MenuItem::with_id(app, "show", "显示 QJchat", true, None::<&str>)?;
    let restart_item = MenuItem::with_id(app, "restart", "重启本地后端", true, None::<&str>)?;
    let open_data_item = MenuItem::with_id(app, "open_data", "打开数据目录", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", "彻底退出", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show_item, &restart_item, &open_data_item, &quit_item])?;

    let mut builder = TrayIconBuilder::new()
        .menu(&menu)
        .tooltip("QJchat")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.unminimize();
                    let _ = win.show();
                    let _ = win.set_focus();
                }
            }
            "restart" => {
                let manager = app.state::<BackendManager>().inner().clone();
                let cur = manager.status();
                let app_c = app.clone();
                std::thread::spawn(move || {
                    let _ = manager.start(&app_c, cur.data_dir, cur.use_cn_mirror);
                });
            }
            "open_data" => {
                let manager = app.state::<BackendManager>();
                let _ = manager.open_data_dir();
            }
            "quit" => {
                let tunnel = app.state::<TunnelManager>();
                tunnel.stop(None, false);
                let manager = app.state::<BackendManager>();
                manager.stop(None);
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.unminimize();
                    let _ = win.show();
                    let _ = win.set_focus();
                }
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    builder.build(app)?;
    Ok(())
}

fn ensure_loopback_no_proxy() {
    for key in ["NO_PROXY", "no_proxy"] {
        let current = std::env::var(key).unwrap_or_default();
        let mut parts: Vec<String> = current
            .split(',')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        for host in ["127.0.0.1", "localhost", "::1"] {
            if !parts.iter().any(|p| p.eq_ignore_ascii_case(host)) {
                parts.push(host.to_string());
            }
        }
        std::env::set_var(key, parts.join(","));
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    ensure_loopback_no_proxy();

    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_http::init())
        .invoke_handler(tauri::generate_handler![
            native_auth_post,
            get_install_prefs,
            get_backend_status,
            setup_and_start_backend,
            stop_backend,
            restart_backend,
            open_data_dir,
            pick_directory,
            get_tunnel_status,
            start_tunnel,
            stop_tunnel,
            set_tunnel_worker_url
        ]);

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let builder = builder.plugin(tauri_plugin_autostart::init(
        tauri_plugin_autostart::MacosLauncher::LaunchAgent,
        Some(vec!["--autostart"]),
    ));

    #[cfg(all(target_os = "windows", feature = "local-backend"))]
    {
        let app = builder
            .setup(|app| {
                let is_autostart = std::env::args().any(|a| a == "--autostart");
                let has_cfg = backend_windows::has_saved_config(app.handle());
                let cfg = backend_windows::load_saved_config(app.handle());
                let manager = BackendManager::new(cfg.clone());
                let tunnel = TunnelManager::new(app.handle());
                app.manage(manager.clone());
                app.manage(tunnel);
                setup_windows_tray(app)?;

                if is_autostart {
                    if let Some(win) = app.get_webview_window("main") {
                        let _ = win.hide();
                    }
                    if has_cfg {
                        let app_handle = app.handle().clone();
                        std::thread::spawn(move || {
                            let _ = manager.start(&app_handle, cfg.data_dir, cfg.use_cn_mirror);
                        });
                    }
                }
                Ok(())
            })
            .on_window_event(|window, event| {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    let manager = window.state::<BackendManager>();
                    let state = manager.status().state;
                    if state == "running" || state == "starting" {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                }
            })
            .build(tauri::generate_context!())
            .expect("error while building QJchat");

        app.run(|app_handle, event| {
            if let RunEvent::Exit = event {
                let tunnel = app_handle.state::<TunnelManager>();
                tunnel.stop(None, false);
                let manager = app_handle.state::<BackendManager>();
                manager.stop(None);
            }
        });
    }

    #[cfg(not(all(target_os = "windows", feature = "local-backend")))]
    {
        builder
            .run(tauri::generate_context!())
            .expect("error while running QJchat");
    }
}
