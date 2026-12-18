use std::fs;
use std::io::{BufRead, BufReader};
use std::net::UdpSocket;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use crate::TunnelStatus;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const CLOUDFLARED_DOWNLOAD_URL: &str =
    "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TunnelConfig {
    #[serde(default)]
    enabled: bool,
    device_id: String,
    write_secret: String,
    read_secret: String,
    #[serde(default)]
    worker_url: String,
}

fn mix64(mut x: u64) -> u64 {
    x = x.wrapping_add(0x9e37_79b9_7f4a_7c15);
    x = (x ^ (x >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    x = (x ^ (x >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    x ^ (x >> 31)
}

fn gen_token(salt: u64, words: usize) -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(0x1234_5678_9abc_def0);
    let pid = std::process::id() as u64;
    let stack_addr = (&salt as *const u64) as u64;
    let mut seed = nanos ^ (pid.wrapping_shl(17)) ^ stack_addr ^ salt;
    let mut out = String::with_capacity(words * 16);
    for i in 0..words {
        seed = mix64(seed ^ (i as u64).wrapping_mul(0x517c_c1b7_2722_0a95));
        out.push_str(&format!("{:016x}", seed));
    }
    out
}

fn config_file_path(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|d| d.join("tunnel-config.json"))
}

fn load_or_create_config(app: &AppHandle) -> TunnelConfig {
    if let Some(path) = config_file_path(app) {
        if let Ok(raw) = fs::read_to_string(&path) {
            if let Ok(cfg) = serde_json::from_str::<TunnelConfig>(&raw) {
                if !cfg.device_id.is_empty()
                    && !cfg.write_secret.is_empty()
                    && !cfg.read_secret.is_empty()
                {
                    return cfg;
                }
            }
        }
    }
    let cfg = TunnelConfig {
        enabled: false,
        device_id: format!("qj-{}", &gen_token(0xA11C_E001, 1)[..12]),
        write_secret: gen_token(0xB22D_F002, 2),
        read_secret: gen_token(0xC33E_0003, 2),
        worker_url: String::new(),
    };
    save_config(app, &cfg);
    cfg
}

fn save_config(app: &AppHandle, cfg: &TunnelConfig) {
    if let Some(path) = config_file_path(app) {
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if let Ok(json) = serde_json::to_string_pretty(cfg) {
            let _ = fs::write(path, json);
        }
    }
}

fn kill_process_tree(pid: u32) {
    let _ = Command::new("taskkill")
        .args(["/PID", &pid.to_string(), "/T", "/F"])
        .creation_flags(CREATE_NO_WINDOW)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
}

fn detect_lan_url(port: u16) -> Option<String> {
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("8.8.8.8:80").ok()?;
    let ip = socket.local_addr().ok()?.ip();
    if ip.is_loopback() || ip.is_unspecified() {
        return None;
    }
    Some(format!("http://{}:{}", ip, port))
}

fn extract_trycloudflare_url(line: &str) -> Option<String> {
    let start = line.find("https://")?;
    let rest = &line[start..];
    let end = rest
        .find(|c: char| c.is_whitespace() || c == '|' || c == '"' || c == '\'' || c == ')')
        .unwrap_or(rest.len());
    let candidate = rest[..end].trim_end_matches('/');
    if candidate.contains(".trycloudflare.com") {
        Some(candidate.to_string())
    } else {
        None
    }
}

fn resolve_cloudflared_path(data_dir: &str) -> PathBuf {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let bundled = dir.join("cloudflared.exe");
            if bundled.exists() {
                return bundled;
            }
        }
    }
    PathBuf::from(data_dir).join("cloudflared.exe")
}

fn ensure_cloudflared_binary(target: &Path) -> Result<(), String> {
    if let Ok(meta) = fs::metadata(target) {
        if meta.len() > 1_000_000 {
            return Ok(());
        }
    }
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("无法创建 cloudflared 目录：{}", e))?;
    }
    let tmp = target.with_extension("exe.downloading");
    let _ = fs::remove_file(&tmp);

    let status = Command::new("curl.exe")
        .args([
            "-fsSL",
            "--retry",
            "2",
            "--connect-timeout",
            "20",
            "-o",
            &tmp.to_string_lossy(),
            CLOUDFLARED_DOWNLOAD_URL,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map_err(|e| format!("调用系统 curl.exe 下载 cloudflared 失败：{}", e))?;

    if !status.success() {
        let _ = fs::remove_file(&tmp);
        return Err(
            "下载 cloudflared 失败，请检查网络连接（GitHub Releases 访问是否畅通）后重试。"
                .to_string(),
        );
    }

    let size = fs::metadata(&tmp).map(|m| m.len()).unwrap_or(0);
    if size < 1_000_000 {
        let _ = fs::remove_file(&tmp);
        return Err("下载的 cloudflared 文件不完整，请稍后重试。".to_string());
    }

    let _ = fs::remove_file(target);
    fs::rename(&tmp, target)
        .map_err(|e| format!("保存 cloudflared.exe 失败：{}", e))?;
    Ok(())
}

fn push_to_worker(
    worker_url: &str,
    device_id: &str,
    write_secret: &str,
    read_secret: &str,
    tunnel_url: &str,
    lan_url: Option<&str>,
) -> bool {
    let base = worker_url.trim().trim_end_matches('/');
    if !base.starts_with("http://") && !base.starts_with("https://") {
        return false;
    }
    let endpoint = format!("{}/v1/update", base);
    let body = serde_json::json!({
        "deviceId": device_id,
        "writeSecret": write_secret,
        "readSecret": read_secret,
        "tunnelUrl": tunnel_url,
        "lanUrl": lan_url,
    })
    .to_string();

    Command::new("curl.exe")
        .args([
            "-fsS",
            "--connect-timeout",
            "10",
            "-X",
            "POST",
            "-H",
            "Content-Type: application/json",
            "-d",
            &body,
            &endpoint,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

struct TunnelInner {
    child: Option<Child>,
    cfg: TunnelConfig,
    status: TunnelStatus,
    generation: u64,
}

#[derive(Clone)]
pub struct TunnelManager {
    inner: Arc<Mutex<TunnelInner>>,
}

impl TunnelManager {
    pub fn new(app: &AppHandle) -> Self {
        let cfg = load_or_create_config(app);
        let status = TunnelStatus {
            supported: true,
            enabled: cfg.enabled,
            state: "stopped".to_string(),
            stage: "未开启".to_string(),
            tunnel_url: None,
            lan_url: None,
            device_id: cfg.device_id.clone(),
            read_secret: cfg.read_secret.clone(),
            worker_url: cfg.worker_url.clone(),
            synced_to_worker: false,
            error: None,
        };
        Self {
            inner: Arc::new(Mutex::new(TunnelInner {
                child: None,
                cfg,
                status,
                generation: 0,
            })),
        }
    }

    pub fn is_enabled(&self) -> bool {
        self.inner
            .lock()
            .map(|g| g.cfg.enabled)
            .unwrap_or(false)
    }

    pub fn status(&self) -> TunnelStatus {
        self.inner
            .lock()
            .map(|g| g.status.clone())
            .unwrap_or_else(|_| TunnelStatus {
                supported: true,
                enabled: false,
                state: "error".to_string(),
                stage: "状态异常".to_string(),
                tunnel_url: None,
                lan_url: None,
                device_id: String::new(),
                read_secret: String::new(),
                worker_url: String::new(),
                synced_to_worker: false,
                error: Some("无法读取远程隧道状态锁".to_string()),
            })
    }

    fn emit_status(app: &AppHandle, status: &TunnelStatus) {
        let _ = app.emit("tunnel-status", status.clone());
    }

    pub fn stop(&self, app: Option<&AppHandle>, persist_disabled: bool) -> TunnelStatus {
        let (pid, cfg_to_save, snapshot) = {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            guard.generation = guard.generation.wrapping_add(1);
            let pid = guard.child.take().map(|mut c| {
                let id = c.id();
                let _ = c.kill();
                id
            });
            if persist_disabled {
                guard.cfg.enabled = false;
            }
            guard.status.enabled = guard.cfg.enabled;
            guard.status.state = "stopped".to_string();
            guard.status.stage = "未开启".to_string();
            guard.status.tunnel_url = None;
            guard.status.synced_to_worker = false;
            guard.status.error = None;
            let cfg_opt = if persist_disabled {
                Some(guard.cfg.clone())
            } else {
                None
            };
            (pid, cfg_opt, guard.status.clone())
        };

        if let Some(pid) = pid {
            kill_process_tree(pid);
        }
        if let (Some(app), Some(cfg)) = (app, cfg_to_save) {
            save_config(app, &cfg);
        }
        if let Some(app) = app {
            Self::emit_status(app, &snapshot);
        }
        snapshot
    }

    pub fn set_worker_url(&self, app: &AppHandle, worker_url: String) -> TunnelStatus {
        let trimmed = worker_url.trim().trim_end_matches('/').to_string();
        let (cfg, tunnel_url, lan_url, snapshot) = {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            guard.cfg.worker_url = trimmed.clone();
            guard.status.worker_url = trimmed;
            guard.status.synced_to_worker = false;
            (
                guard.cfg.clone(),
                guard.status.tunnel_url.clone(),
                guard.status.lan_url.clone(),
                guard.status.clone(),
            )
        };
        save_config(app, &cfg);
        Self::emit_status(app, &snapshot);

        if let Some(t_url) = tunnel_url {
            if !cfg.worker_url.is_empty() {
                let inner_c = self.inner.clone();
                let app_c = app.clone();
                thread::spawn(move || {
                    let ok = push_to_worker(
                        &cfg.worker_url,
                        &cfg.device_id,
                        &cfg.write_secret,
                        &cfg.read_secret,
                        &t_url,
                        lan_url.as_deref(),
                    );
                    let snap = {
                        let mut guard = inner_c.lock().unwrap_or_else(|e| e.into_inner());
                        guard.status.synced_to_worker = ok;
                        guard.status.clone()
                    };
                    Self::emit_status(&app_c, &snap);
                });
            }
        }
        snapshot
    }

    pub fn start(
        &self,
        app: &AppHandle,
        port: u16,
        data_dir: String,
        worker_url_override: Option<String>,
    ) -> Result<TunnelStatus, String> {
        self.stop(None, false);

        let lan_url = detect_lan_url(port);
        let (generation, cfg, initial_status) = {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            guard.generation = guard.generation.wrapping_add(1);
            guard.cfg.enabled = true;
            if let Some(w) = worker_url_override {
                guard.cfg.worker_url = w.trim().trim_end_matches('/').to_string();
            }
            guard.status.enabled = true;
            guard.status.state = "downloading".to_string();
            guard.status.stage = "正在准备 cloudflared 组件…".to_string();
            guard.status.tunnel_url = None;
            guard.status.lan_url = lan_url.clone();
            guard.status.worker_url = guard.cfg.worker_url.clone();
            guard.status.synced_to_worker = false;
            guard.status.error = None;
            (guard.generation, guard.cfg.clone(), guard.status.clone())
        };
        save_config(app, &cfg);
        Self::emit_status(app, &initial_status);

        let bin_path = resolve_cloudflared_path(&data_dir);
        let inner_c = self.inner.clone();
        let app_c = app.clone();

        thread::spawn(move || {
            if let Err(err) = ensure_cloudflared_binary(&bin_path) {
                let snap = {
                    let mut guard = inner_c.lock().unwrap_or_else(|e| e.into_inner());
                    if guard.generation != generation {
                        return;
                    }
                    guard.status.state = "error".to_string();
                    guard.status.stage = "下载失败".to_string();
                    guard.status.error = Some(err);
                    guard.status.clone()
                };
                Self::emit_status(&app_c, &snap);
                return;
            }

            {
                let mut guard = inner_c.lock().unwrap_or_else(|e| e.into_inner());
                if guard.generation != generation {
                    return;
                }
                guard.status.state = "starting".to_string();
                guard.status.stage = "正在建立 Cloudflare 免费远程隧道…".to_string();
                Self::emit_status(&app_c, &guard.status);
            }

            let target_url = format!("http://127.0.0.1:{}", port);
            let mut child = match Command::new(&bin_path)
                .args(["tunnel", "--no-autoupdate", "--url", &target_url])
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
            {
                Ok(c) => c,
                Err(e) => {
                    let snap = {
                        let mut guard = inner_c.lock().unwrap_or_else(|e| e.into_inner());
                        if guard.generation != generation {
                            return;
                        }
                        guard.status.state = "error".to_string();
                        guard.status.stage = "启动失败".to_string();
                        guard.status.error = Some(format!("启动 cloudflared 失败：{}", e));
                        guard.status.clone()
                    };
                    Self::emit_status(&app_c, &snap);
                    return;
                }
            };

            let stderr = child.stderr.take();
            {
                let mut guard = inner_c.lock().unwrap_or_else(|e| e.into_inner());
                if guard.generation != generation {
                    let pid = child.id();
                    let _ = child.kill();
                    kill_process_tree(pid);
                    return;
                }
                guard.child = Some(child);
            }

            let mut found_url = false;
            if let Some(err_stream) = stderr {
                let reader = BufReader::new(err_stream);
                for line in reader.lines().map_while(Result::ok) {
                    if !found_url {
                        if let Some(url) = extract_trycloudflare_url(&line) {
                            found_url = true;
                            let worker_cfg = {
                                let mut guard = inner_c.lock().unwrap_or_else(|e| e.into_inner());
                                if guard.generation != generation {
                                    return;
                                }
                                guard.status.state = "running".to_string();
                                guard.status.stage = "远程隧道已就绪".to_string();
                                guard.status.tunnel_url = Some(url.clone());
                                guard.status.error = None;
                                Self::emit_status(&app_c, &guard.status);
                                guard.cfg.clone()
                            };

                            if !worker_cfg.worker_url.is_empty() {
                                let inner_w = inner_c.clone();
                                let app_w = app_c.clone();
                                let lan_w = lan_url.clone();
                                thread::spawn(move || {
                                    let ok = push_to_worker(
                                        &worker_cfg.worker_url,
                                        &worker_cfg.device_id,
                                        &worker_cfg.write_secret,
                                        &worker_cfg.read_secret,
                                        &url,
                                        lan_w.as_deref(),
                                    );
                                    let snap = {
                                        let mut guard =
                                            inner_w.lock().unwrap_or_else(|e| e.into_inner());
                                        if guard.generation != generation {
                                            return;
                                        }
                                        guard.status.synced_to_worker = ok;
                                        guard.status.clone()
                                    };
                                    Self::emit_status(&app_w, &snap);
                                });
                            }
                        }
                    }
                }
            }

            // Stream ended: cloudflared exited
            let snap = {
                let mut guard = inner_c.lock().unwrap_or_else(|e| e.into_inner());
                if guard.generation != generation {
                    return;
                }
                guard.child = None;
                guard.status.state = "error".to_string();
                guard.status.stage = "隧道已断开".to_string();
                guard.status.tunnel_url = None;
                guard.status.synced_to_worker = false;
                if guard.status.error.is_none() {
                    guard.status.error = Some(
                        "Cloudflare 隧道连接意外中断，请点击「重新开启」或检查网络。".to_string(),
                    );
                }
                guard.status.clone()
            };
            Self::emit_status(&app_c, &snap);
        });

        Ok(initial_status)
    }
}
