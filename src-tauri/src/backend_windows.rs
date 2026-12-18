use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager};

use crate::{BackendConfig, BackendLogEvent, BackendStatus};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const OPEN_WEBUI_SPEC: &str = "open-webui@0.14.2";

pub fn default_data_dir() -> String {
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        PathBuf::from(local_app_data)
            .join("QJchat")
            .join("open-webui")
            .to_string_lossy()
            .into_owned()
    } else {
        PathBuf::from("C:\\QJchat\\open-webui")
            .to_string_lossy()
            .into_owned()
    }
}

fn config_file_path(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|d| d.join("backend-config.json"))
}

pub fn has_saved_config(app: &AppHandle) -> bool {
    config_file_path(app).map(|p| p.exists()).unwrap_or(false)
}

pub fn load_saved_config(app: &AppHandle) -> BackendConfig {
    if let Some(path) = config_file_path(app) {
        if let Ok(raw) = fs::read_to_string(&path) {
            if let Ok(cfg) = serde_json::from_str::<BackendConfig>(&raw) {
                if !cfg.data_dir.trim().is_empty() {
                    return cfg;
                }
            }
        }
    }
    BackendConfig {
        data_dir: default_data_dir(),
        use_cn_mirror: true,
    }
}

fn save_config(app: &AppHandle, cfg: &BackendConfig) {
    if let Some(path) = config_file_path(app) {
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if let Ok(json) = serde_json::to_string_pretty(cfg) {
            let _ = fs::write(path, json);
        }
    }
}

fn resolve_uv_binary() -> PathBuf {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let bundled = dir.join("uv.exe");
            if bundled.exists() {
                return bundled;
            }
            let triple = dir.join("uv-x86_64-pc-windows-msvc.exe");
            if triple.exists() {
                return triple;
            }
        }
    }
    PathBuf::from("uv")
}

fn find_free_port() -> Option<u16> {
    for port in 8080..=8099 {
        if let Ok(listener) = TcpListener::bind(("127.0.0.1", port)) {
            drop(listener);
            return Some(port);
        }
    }
    None
}

fn probe_health(port: u16) -> bool {
    let addr: SocketAddr = ([127, 0, 0, 1], port).into();
    let mut stream = match TcpStream::connect_timeout(&addr, Duration::from_millis(800)) {
        Ok(s) => s,
        Err(_) => return false,
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(1200)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(800)));
    let req = format!(
        "GET /api/version HTTP/1.0\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n\r\n",
        port
    );
    if stream.write_all(req.as_bytes()).is_err() {
        return false;
    }
    let mut buf = [0u8; 256];
    let n = match stream.read(&mut buf) {
        Ok(n) if n > 0 => n,
        _ => return false,
    };
    let head = String::from_utf8_lossy(&buf[..n]);
    head.starts_with("HTTP/1.0 200") || head.starts_with("HTTP/1.1 200")
}

fn kill_process_tree(pid: u32) {
    let _ = Command::new("taskkill")
        .args(["/PID", &pid.to_string(), "/T", "/F"])
        .creation_flags(CREATE_NO_WINDOW)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
}

struct BackendInner {
    child: Option<Child>,
    status: BackendStatus,
    generation: u64,
}

#[derive(Clone)]
pub struct BackendManager {
    inner: Arc<Mutex<BackendInner>>,
}

impl BackendManager {
    pub fn new(initial: BackendConfig) -> Self {
        Self {
            inner: Arc::new(Mutex::new(BackendInner {
                child: None,
                status: BackendStatus {
                    supported: true,
                    state: "stopped".to_string(),
                    stage: "未启动".to_string(),
                    port: None,
                    url: None,
                    data_dir: initial.data_dir,
                    use_cn_mirror: initial.use_cn_mirror,
                    error: None,
                },
                generation: 0,
            })),
        }
    }

    pub fn status(&self) -> BackendStatus {
        self.inner
            .lock()
            .map(|g| g.status.clone())
            .unwrap_or_else(|_| BackendStatus {
                supported: true,
                state: "error".to_string(),
                stage: "状态异常".to_string(),
                port: None,
                url: None,
                data_dir: default_data_dir(),
                use_cn_mirror: true,
                error: Some("无法读取后端状态锁".to_string()),
            })
    }

    fn emit_log(app: &AppHandle, stream: &str, line: impl Into<String>) {
        let _ = app.emit(
            "backend-log",
            BackendLogEvent {
                line: line.into(),
                stream: stream.to_string(),
            },
        );
    }

    fn emit_status(app: &AppHandle, status: &BackendStatus) {
        let _ = app.emit("backend-status", status.clone());
    }

    pub fn stop(&self, app: Option<&AppHandle>) -> BackendStatus {
        let (pid, snapshot) = {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            guard.generation = guard.generation.wrapping_add(1);
            let pid = guard.child.take().map(|mut c| {
                let id = c.id();
                let _ = c.kill();
                id
            });
            guard.status.state = "stopped".to_string();
            guard.status.stage = "已停止".to_string();
            guard.status.port = None;
            guard.status.url = None;
            guard.status.error = None;
            (pid, guard.status.clone())
        };

        if let Some(pid) = pid {
            kill_process_tree(pid);
        }
        if let Some(app) = app {
            Self::emit_log(app, "system", "已停止本地 Open WebUI 后端。");
            Self::emit_status(app, &snapshot);
        }
        snapshot
    }

    pub fn start(
        &self,
        app: &AppHandle,
        data_dir: String,
        use_cn_mirror: bool,
    ) -> Result<BackendStatus, String> {
        let trimmed_dir = if data_dir.trim().is_empty() {
            default_data_dir()
        } else {
            data_dir.trim().to_string()
        };

        // Ensure previous child tree is cleanly stopped before starting a new one
        self.stop(None);

        let root = PathBuf::from(&trimmed_dir);
        let sub_data = root.join("data");
        let sub_hf = root.join("hf");
        let sub_uv_cache = root.join("uv-cache");
        let sub_uv_python = root.join("uv-python");
        let sub_uv_tools = root.join("uv-tools");
        for dir in [&root, &sub_data, &sub_hf, &sub_uv_cache, &sub_uv_python, &sub_uv_tools] {
            fs::create_dir_all(dir)
                .map_err(|e| format!("无法创建数据目录 {}: {}", dir.display(), e))?;
        }

        let cfg = BackendConfig {
            data_dir: trimmed_dir.clone(),
            use_cn_mirror,
        };
        save_config(app, &cfg);

        let port = find_free_port()
            .ok_or_else(|| "端口 8080–8099 均被占用，请释放一个空闲端口后重试".to_string())?;
        let url = format!("http://127.0.0.1:{}", port);
        let uv_bin = resolve_uv_binary();

        Self::emit_log(
            app,
            "system",
            format!(
                "正在准备本地后端：{}（端口 {}，数据目录 {}）",
                OPEN_WEBUI_SPEC, port, trimmed_dir
            ),
        );
        Self::emit_log(
            app,
            "system",
            format!("使用运行时：{}", uv_bin.display()),
        );

        let mut cmd = Command::new(&uv_bin);
        cmd.args([
            "tool",
            "run",
            "--python",
            "3.12",
            OPEN_WEBUI_SPEC,
            "serve",
            "--host",
            "127.0.0.1",
            "--port",
            &port.to_string(),
        ])
        .env("DATA_DIR", &sub_data)
        .env("HF_HOME", &sub_hf)
        .env("UV_CACHE_DIR", &sub_uv_cache)
        .env("UV_PYTHON_INSTALL_DIR", &sub_uv_python)
        .env("UV_TOOL_DIR", &sub_uv_tools)
        .env("ENABLE_OLLAMA_API", "False")
        .env("ENABLE_VERSION_UPDATE_CHECK", "False")
        .env("SCARF_NO_ANALYTICS", "True")
        .env("DO_NOT_TRACK", "True")
        .env("WEBUI_URL", &url)
        .env("CORS_ALLOW_ORIGIN", "*")
        .env("PYTHONIOENCODING", "utf-8")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .creation_flags(CREATE_NO_WINDOW);

        if use_cn_mirror {
            cmd.env("UV_INDEX_URL", "https://pypi.tuna.tsinghua.edu.cn/simple")
                .env("PIP_INDEX_URL", "https://pypi.tuna.tsinghua.edu.cn/simple")
                .env("HF_ENDPOINT", "https://hf-mirror.com");
            Self::emit_log(app, "system", "已启用国内 PyPI 镜像加速（清华源）。");
        }

        let mut child = cmd.spawn().map_err(|e| {
            format!(
                "启动 uv 失败（{}）：{}。请确认安装包完整且未被安全软件拦截。",
                uv_bin.display(),
                e
            )
        })?;

        let stdout = child.stdout.take();
        let stderr = child.stderr.take();

        let (generation, initial_status) = {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            guard.generation = guard.generation.wrapping_add(1);
            guard.child = Some(child);
            guard.status = BackendStatus {
                supported: true,
                state: "starting".to_string(),
                stage: "正在准备 Python 3.12 与 Open WebUI 0.14.2…".to_string(),
                port: Some(port),
                url: Some(url.clone()),
                data_dir: trimmed_dir.clone(),
                use_cn_mirror,
                error: None,
            };
            (guard.generation, guard.status.clone())
        };
        Self::emit_status(app, &initial_status);

        // Stream stdout
        if let Some(out) = stdout {
            let app_c = app.clone();
            let inner_c = self.inner.clone();
            thread::spawn(move || {
                let reader = BufReader::new(out);
                for line in reader.lines().map_while(Result::ok) {
                    update_stage_from_line(&app_c, &inner_c, generation, &line);
                    Self::emit_log(&app_c, "stdout", line);
                }
            });
        }

        // Stream stderr (uv writes progress/download messages here)
        if let Some(err) = stderr {
            let app_c = app.clone();
            let inner_c = self.inner.clone();
            thread::spawn(move || {
                let reader = BufReader::new(err);
                for line in reader.lines().map_while(Result::ok) {
                    update_stage_from_line(&app_c, &inner_c, generation, &line);
                    Self::emit_log(&app_c, "stderr", line);
                }
            });
        }

        // Readiness & process watchdog thread (up to 15 minutes for first-time download)
        let app_c = app.clone();
        let inner_c = self.inner.clone();
        thread::spawn(move || {
            let deadline = Instant::now() + Duration::from_secs(15 * 60);
            loop {
                thread::sleep(Duration::from_millis(1000));

                // Check if generation changed or child exited prematurely
                let exited: Option<Option<i32>> = {
                    let mut guard = inner_c.lock().unwrap_or_else(|e| e.into_inner());
                    if guard.generation != generation {
                        return;
                    }
                    if let Some(ref mut ch) = guard.child {
                        match ch.try_wait() {
                            Ok(Some(code)) => Some(code.code()),
                            _ => None,
                        }
                    } else {
                        return;
                    }
                };

                if let Some(code) = exited {
                    let snapshot = {
                        let mut guard = inner_c.lock().unwrap_or_else(|e| e.into_inner());
                        if guard.generation != generation {
                            return;
                        }
                        guard.child = None;
                        guard.status.state = "error".to_string();
                        guard.status.stage = "启动失败".to_string();
                        guard.status.error = Some(format!(
                            "本地后端进程意外退出（退出码：{}），请展开日志查看详情。",
                            code.map(|c| c.to_string()).unwrap_or_else(|| "未知".into())
                        ));
                        guard.status.clone()
                    };
                    Self::emit_log(&app_c, "system", snapshot.error.clone().unwrap_or_default());
                    Self::emit_status(&app_c, &snapshot);
                    return;
                }

                if probe_health(port) {
                    let snapshot = {
                        let mut guard = inner_c.lock().unwrap_or_else(|e| e.into_inner());
                        if guard.generation != generation {
                            return;
                        }
                        guard.status.state = "running".to_string();
                        guard.status.stage = format!("运行中 · 端口 {}", port);
                        guard.status.port = Some(port);
                        guard.status.url = Some(url.clone());
                        guard.status.error = None;
                        guard.status.clone()
                    };
                    Self::emit_log(
                        &app_c,
                        "system",
                        format!("本地 Open WebUI 已就绪：{}", url),
                    );
                    Self::emit_status(&app_c, &snapshot);
                    if let Some(tunnel) = app_c.try_state::<crate::tunnel_windows::TunnelManager>() {
                        if tunnel.is_enabled() {
                            let _ = tunnel.start(&app_c, port, snapshot.data_dir.clone(), None);
                        }
                    }
                    return;
                }

                if Instant::now() >= deadline {
                    let pid = {
                        let mut guard = inner_c.lock().unwrap_or_else(|e| e.into_inner());
                        if guard.generation != generation {
                            return;
                        }
                        let pid = guard.child.take().map(|c| c.id());
                        guard.status.state = "error".to_string();
                        guard.status.stage = "启动超时".to_string();
                        guard.status.error = Some(
                            "等待本地后端就绪超时（15 分钟），请检查网络连接或展开日志排查。"
                                .to_string(),
                        );
                        Self::emit_status(&app_c, &guard.status);
                        pid
                    };
                    if let Some(pid) = pid {
                        kill_process_tree(pid);
                    }
                    return;
                }
            }
        });

        Ok(initial_status)
    }

    pub fn open_data_dir(&self) -> Result<(), String> {
        let dir = self.status().data_dir;
        let path = Path::new(&dir);
        if !path.exists() {
            fs::create_dir_all(path)
                .map_err(|e| format!("无法创建数据目录 {}: {}", dir, e))?;
        }
        Command::new("explorer")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("无法打开资源管理器：{}", e))?;
        Ok(())
    }
}

fn update_stage_from_line(
    app: &AppHandle,
    inner: &Arc<Mutex<BackendInner>>,
    generation: u64,
    line: &str,
) {
    let lower = line.to_lowercase();
    let next_stage = if lower.contains("cpython") || lower.contains("downloading python") {
        Some("正在下载 Python 3.12 运行时…")
    } else if lower.contains("downloading") {
        Some("正在下载 Open WebUI 依赖包…")
    } else if lower.contains("installed") || lower.contains("installing") {
        Some("正在安装依赖环境…")
    } else if lower.contains("uvicorn") || lower.contains("started server") {
        Some("正在启动 Open WebUI 服务…")
    } else {
        None
    };

    if let Some(stage) = next_stage {
        let mut guard = inner.lock().unwrap_or_else(|e| e.into_inner());
        if guard.generation == generation && guard.status.state == "starting" && guard.status.stage != stage {
            guard.status.stage = stage.to_string();
            let _ = app.emit("backend-status", guard.status.clone());
        }
    }
}
