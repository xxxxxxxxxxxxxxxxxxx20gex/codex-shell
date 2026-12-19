use super::{AppServerState, Ordering, State};
use crate::{
    channel_probe::install_crypto_provider, config::{is_allowed_base_url, key_for_destination},
};
use serde_json::{Value, json};
use std::time::Duration;

// thread/sample inherits the full agent context. Titles only need a short, text-only input.
fn title_request(model: &str, text: &str) -> Value {
    json!({
        "model": model,
        "instructions": "用用户的语言概括主题，保留关键词。只输出简短会话标题（约12字），不回答问题。",
        "input": [{"role":"user", "content":[{"type":"input_text", "text":text.chars().take(160).collect::<String>()}]}],
        "max_output_tokens": 96,
        "store": false,
        "stream": true,
    })
}

fn response_title(bytes: &[u8]) -> Option<String> {
    let body = std::str::from_utf8(bytes).ok()?;
    let mut done_text = None;
    let response = if body.trim_start().starts_with('{') {
        serde_json::from_str::<Value>(body).ok()?
    } else {
        let mut completed = None;
        for line in body.lines().filter_map(|line| line.strip_prefix("data:")) {
            if line.trim() == "[DONE]" {
                break;
            }
            let mut event = serde_json::from_str::<Value>(line).ok()?;
            match event["type"].as_str() {
                Some("response.output_text.done") => {
                    done_text = event["text"].as_str().map(str::to_owned)
                }
                Some("response.completed") => {
                    completed = event.get_mut("response").map(Value::take)
                }
                Some("response.failed" | "response.incomplete" | "error") => return None,
                _ => {}
            }
        }
        completed?
    };
    if response
        .get("status")
        .is_some_and(|status| status != "completed")
    {
        return None;
    }
    let text = response["output"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|item| item["type"] == "message" && item["role"] == "assistant")
        .flat_map(|item| item["content"].as_array().into_iter().flatten())
        .find(|part| part["type"] == "output_text")
        .and_then(|part| part["text"].as_str())
        .or(done_text.as_deref())?
        .trim()
        .trim_matches(['"', '“', '”', '《', '》'])
        .trim();
    (!text.is_empty() && text.lines().count() == 1 && text.chars().count() <= 60)
        .then(|| text.to_owned())
}

#[tauri::command]
pub async fn generate_thread_title(
    app: tauri::AppHandle,
    state: State<'_, AppServerState>,
    generation: u64,
    model: String,
    text: String,
) -> Result<Option<String>, String> {
    let (channel, local) = {
        let session = state.session.lock().map_err(|_| "运行环境不可用")?;
        let Some(session) = session.as_ref() else {
            return Ok(None);
        };
        if state.next_generation.load(Ordering::Relaxed) != generation {
            return Ok(None);
        }
        let local = session.bridge.as_ref()
            .map(|bridge| (bridge.base_url.clone(), bridge.token.clone()));
        if session.channel.mixed_routes().is_some() && local.is_none() {
            return Ok(None);
        }
        (session.channel.clone(), local)
    };
    if !is_allowed_base_url(&channel.base_url) || text.trim().is_empty() || model.trim().is_empty()
    {
        return Ok(None);
    }
    let (base, key) = match local {
        Some(pair) => pair,
        None => {
            let key = key_for_destination(&app, &channel.id, &channel.base_url)?;
            (channel.base_url, key)
        }
    };
    let url = format!("{}/responses", base.trim_end_matches('/'));
    request_title(&url, &key, &model, &text).await
}

async fn request_title(
    url: &str,
    key: &str,
    model: &str,
    text: &str,
) -> Result<Option<String>, String> {
    install_crypto_provider();
    let mut builder = reqwest::Client::builder();
    if url.starts_with("http://127.0.0.1:") {
        builder = builder.no_proxy();
    }
    let client = builder
        .timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .build()
        .map_err(|_| "无法初始化标题请求")?;
    let mut response = client
        .post(url)
        .bearer_auth(key)
        .json(&title_request(model, text))
        .send()
        .await
        .map_err(|_| "标题请求未完成")?;
    if !response.status().is_success() {
        return Err(format!("标题请求返回 HTTP {}", response.status()));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "标题响应未完成")? {
        if bytes.len() + chunk.len() > 64 * 1024 {
            return Err("标题响应过长".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(response_title(&bytes))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpListener;

    #[test]
    fn only_accepts_finished_single_line_titles() {
        let response = |title: &str| json!({"output":[{"type":"message","role":"assistant","content":[{"type":"output_text","text":title}]}]});
        assert_eq!(
            response_title(response("“宁波美食”").to_string().as_bytes()).as_deref(),
            Some("宁波美食")
        );
        for text in ["", "两行\n输出", &"太长".repeat(31)] {
            assert_eq!(response_title(response(text).to_string().as_bytes()), None);
        }
        let done = "data: {\"type\":\"response.output_text.done\",\"text\":\"厦门旅行\"}\r\n\r\n";
        assert_eq!(response_title(done.as_bytes()), None);
        let completed =
            format!("{done}data: {{\"type\":\"response.completed\",\"response\":{{}}}}\n\n");
        assert_eq!(
            response_title(completed.as_bytes()).as_deref(),
            Some("厦门旅行")
        );
    }

    #[test]
    fn sends_one_bounded_text_request_to_local_provider() {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/v1/responses", server.local_addr().unwrap());
        let worker = std::thread::spawn(move || {
            let (mut socket, _) = server.accept().unwrap();
            socket
                .set_read_timeout(Some(Duration::from_secs(5)))
                .unwrap();
            let mut reader = BufReader::new(&socket);
            let mut lines = reader.by_ref().lines().map(Result::unwrap);
            assert_eq!(lines.next().unwrap(), "POST /v1/responses HTTP/1.1");
            let headers: Vec<_> = lines.take_while(|line| !line.is_empty()).collect();
            let length = headers
                .iter()
                .find_map(|line| {
                    line.to_lowercase()
                        .strip_prefix("content-length: ")?
                        .parse::<usize>()
                        .ok()
                })
                .unwrap();
            let mut buffer = vec![0; length];
            reader.read_exact(&mut buffer).unwrap();
            let payload: Value = serde_json::from_slice(&buffer).unwrap();
            assert_eq!(
                payload["input"],
                json!([{"role":"user", "content":[{"type":"input_text","text":"舟".repeat(160)}]}])
            );
            assert_eq!(payload["model"], "fixture");
            assert_eq!(payload["max_output_tokens"], 96);
            assert!(payload.get("tools").is_none());
            let event = json!({"type":"response.completed","response":{"status":"completed","output":[{"type":"message","role":"assistant","content":[{"type":"output_text","text":"旅行路线"}]}]}});
            write!(socket, "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\ndata: {event}\n\ndata: [DONE]\n\n").unwrap();
        });
        let result = tauri::async_runtime::block_on(request_title(
            &url,
            "fixture",
            "fixture",
            &"舟".repeat(2000),
        ))
        .unwrap();
        worker.join().unwrap();
        assert_eq!(result.as_deref(), Some("旅行路线"));
    }
}
