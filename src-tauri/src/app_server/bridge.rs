use crate::config::{Channel, gateway::ModelRoute};
use std::{
    io::{BufRead, BufReader, Read, Write},
    path::Path,
    process::{Child, Command, Stdio},
    sync::mpsc,
    time::Duration,
};

pub(crate) struct Bridge {
    child: Child,
    pub base_url: String,
    pub token: String,
}

impl Drop for Bridge {
    fn drop(&mut self) {
        // Dropping the pipe also handles unexpected termination of the desktop app.
        self.child.stdin.take();
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[derive(serde::Deserialize)]
struct Ready {
    port: u16,
    token: String,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Start<'a> {
    base_url: &'a str,
    key: &'a str,
    models: &'a [ModelRoute],
}

impl Bridge {
    pub(crate) fn launch(
        executable: &Path,
        channel: &Channel,
        api_key: &str,
    ) -> Result<Option<Self>, String> {
        let Some(models) = channel.mixed_routes() else {
            return Ok(None);
        };
        crate::config::gateway::validate(models)?;
        if !crate::config::is_allowed_base_url(&channel.base_url) || api_key.is_empty() {
            return Err("请检查渠道地址和密钥。".into());
        }
        let packet = serde_json::to_vec(&Start {
            base_url: &channel.base_url,
            key: api_key,
            models,
        })
        .map_err(|_| "无法编码兼容通道配置")?;
        if packet.len() >= 1024 * 1024 {
            return Err("兼容通道配置过长".into());
        }
        let mut cmd = Command::new(executable);
        cmd.stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .env_clear();
        for name in ["SystemRoot", "WINDIR", "TEMP", "TMP"] {
            if let Some(value) = std::env::var_os(name) {
                cmd.env(name, value);
            }
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(super::CREATE_NO_WINDOW);
        }
        let mut process = Self {
            child: cmd
                .spawn()
                .map_err(|_| "无法启动模型兼容组件，请检查安装文件。")?,
            base_url: String::new(),
            token: String::new(),
        };
        let mut stdin = process.child.stdin.take().ok_or("无法连接兼容组件")?;
        let stdout = process.child.stdout.take().ok_or("无法连接兼容组件")?;
        let (send, receive) = mpsc::sync_channel(1);
        std::thread::spawn(move || {
            let mut line = String::new();
            if stdin
                .write_all(&packet)
                .and_then(|_| stdin.write_all(b"\n"))
                .is_ok()
                && BufReader::new(stdout.take(1024))
                    .read_line(&mut line)
                    .is_ok()
                && let Ok(ready) = serde_json::from_str::<Ready>(&line)
                && ready.port != 0
                && ready.token.len() == 64
                && ready.token.bytes().all(|b| b.is_ascii_hexdigit())
            {
                let _ = send.send((ready, stdin));
            }
        });
        let (ready, pipe) = receive
            .recv_timeout(Duration::from_secs(5))
            .map_err(|_| "模型兼容组件启动失败，请检查配置或切回原生渠道。")?;
        process.child.stdin = Some(pipe);
        process.base_url = format!("http://127.0.0.1:{}/v1", ready.port);
        process.token = ready.token;
        Ok(Some(process))
    }
}
