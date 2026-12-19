use crate::config::gateway::{Protocol, valid_id};
use serde::Serialize;
use serde_json::Value;
use std::collections::HashSet;

#[derive(Debug, Serialize, PartialEq, Eq, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredModel {
    pub id: String,
    pub protocol: Option<Protocol>,
    pub tool_only: bool,
}

// Only read protocol hints. Remote descriptions, prompts and tool schemas are not trusted.
pub(super) fn parse(body: &str) -> Option<Vec<DiscoveredModel>> {
    let root: Value = serde_json::from_str(body).ok()?;
    if !root["error"].is_null() || root["success"] == false {
        return None;
    }
    let (items, field) = match root.get("data") {
        Some(data) => (data.as_array()?, "id"),
        None => (root.get("models")?.as_array()?, "slug"),
    };
    if items.len() > 1000 {
        return None;
    }
    let mut seen = HashSet::new();
    let mut models = Vec::new();
    for item in items {
        let id = item[field].as_str()?;
        if !valid_id(id) {
            return None;
        }
        if !seen.insert(id) {
            continue;
        }
        let endpoints: Vec<_> = item["supported_endpoint_types"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .collect();
        let supports = |types: &[&str]| types.iter().any(|t| endpoints.contains(t));
        let tool_only = matches!(
            item["type"].as_str(),
            Some("image" | "video" | "audio" | "embedding" | "rerank")
        ) || supports(&[
            "image-generation",
            "image",
            "images",
            "embeddings",
            "audio",
            "video",
            "rerank",
        ]) || [
            "gpt-image-",
            "text-embedding-",
            "dall-e-",
            "whisper-",
            "tts-",
        ]
        .iter()
        .any(|prefix| id.starts_with(prefix));
        let protocol = if tool_only {
            None
        } else if field == "slug"
            || supports(&[
                "openai-response",
                "openai-responses",
                "responses",
                "/v1/responses",
            ])
        {
            Some(Protocol::Responses)
        } else if supports(&["openai", "chat", "chat-completions", "/v1/chat/completions"]) {
            Some(Protocol::Chat)
        } else if supports(&["anthropic", "claude", "/v1/messages"]) {
            Some(Protocol::Claude)
        } else if supports(&["gemini", "generateContent"]) {
            Some(Protocol::Gemini)
        } else {
            None
        };
        models.push(DiscoveredModel {
            id: id.to_owned(),
            protocol,
            tool_only,
        });
    }
    Some(models)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn directory_preserves_aliases_and_prefers_responses() {
        let rows = parse(r#"{"data":[{"id":"AbC","supported_endpoint_types":["openai","openai-response"]},{"id":"AbC"},{"id":"abc"},{"id":"gpt-image-2","supported_endpoint_types":["openai"]}]}"#).unwrap();
        assert_eq!(rows.len(), 3);
        assert_eq!(rows[0].id, "AbC");
        assert_eq!(rows[0].protocol, Some(Protocol::Responses));
        assert_eq!(rows[1].protocol, None);
        assert!(rows[2].tool_only);
        assert!(parse(r#"{"data":[{"id":" "}]}"#).is_none());
        assert_eq!(
            parse(r#"{"models":[{"slug":"native"}]}"#).unwrap()[0].protocol,
            Some(Protocol::Responses)
        );
    }
}
