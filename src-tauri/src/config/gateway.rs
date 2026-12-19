use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Protocol {
    Responses,
    Chat,
    Claude,
    Gemini,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct ModelRoute {
    pub id: String,
    pub protocol: Protocol,
}

pub fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 256 && id.trim() == id && !id.chars().any(char::is_control)
}

pub fn validate(routes: &[ModelRoute]) -> Result<(), String> {
    let mut seen = HashSet::new();
    if routes.is_empty()
        || routes.len() > 1000
        || routes
            .iter()
            .any(|r| !valid_id(&r.id) || !seen.insert(&r.id))
    {
        return Err("请选择 1–1000 个不同的对话模型，检查模型 ID 是否有效。".into());
    }
    for route in routes.iter().filter(|r| r.protocol == Protocol::Gemini) {
        let name = route.id.strip_prefix("models/").unwrap_or(&route.id);
        if matches!(name, "" | "." | "..") || name.contains(['/', '\\', ':', '?', '#', '%']) {
            return Err("Gemini 模型 ID 必须是单个模型名称或 models/名称。".into());
        }
    }
    Ok(())
}

impl super::Channel {
    pub fn mixed_routes(&self) -> Option<&[ModelRoute]> {
        match &self.catalog {
            super::ChannelCatalog::Gateway { models }
                if models.iter().any(|m| m.protocol != Protocol::Responses) =>
            {
                Some(models)
            }
            _ => None,
        }
    }
}
