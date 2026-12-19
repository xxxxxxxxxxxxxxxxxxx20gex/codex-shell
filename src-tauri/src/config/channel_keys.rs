use super::{
    AppHandle, Channel, ChannelSecretChange, ModelSettings, SETTINGS_LOCK, config_path,
    read_settings_file,
};
use crate::credentials::read_channel_secret;

fn same_destination(settings: &ModelSettings, id: &str, base_url: &str) -> bool {
    settings.channels.iter().any(|channel| {
        channel.id == id
            && channel.base_url.trim_end_matches('/') == base_url.trim().trim_end_matches('/')
    })
}

const REENTER_KEY: &str = "渠道地址已更改，请重新填写 API Key。";

// Hold the same lock as save_model_settings until both values have been read.
pub(crate) fn active_channel_with_key(app: &AppHandle) -> Result<(Channel, String), String> {
    let _guard = SETTINGS_LOCK.lock().map_err(|_| "模型配置锁不可用")?;
    let settings = read_settings_file(&config_path(app)?)?;
    let channel = settings
        .active_channel()
        .ok_or("尚未配置模型渠道，请先在设置中新增渠道")?;
    let key = read_channel_secret(&channel.id)?
        .ok_or_else(|| format!("渠道「{}」尚未保存 API Key", channel.name))?;
    Ok((channel.clone(), key))
}

pub(crate) fn key_for_destination(
    app: &AppHandle,
    id: &str,
    base_url: &str,
) -> Result<String, String> {
    let _guard = SETTINGS_LOCK.lock().map_err(|_| "模型配置锁不可用")?;
    let current = read_settings_file(&config_path(app)?)?;
    if !same_destination(&current, id, base_url) {
        return Err(REENTER_KEY.into());
    }
    read_channel_secret(id)?.ok_or_else(|| "该渠道尚未保存 API Key".into())
}

pub(super) fn validate_destinations(
    current: &ModelSettings,
    next: &ModelSettings,
    change: Option<&ChannelSecretChange>,
    has_key: impl Fn(&str) -> Result<bool, String>,
) -> Result<(), String> {
    for channel in &next.channels {
        if same_destination(current, &channel.id, &channel.base_url)
            || change.is_some_and(|update| update.channel_id == channel.id)
        {
            continue;
        }
        // Includes reusing the ID of a previously removed channel.
        if has_key(&channel.id)? {
            return Err(REENTER_KEY.into());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::default_settings;

    #[test]
    fn stored_key_requires_the_same_channel_and_api_root() {
        let current = default_settings();
        let channel = &current.channels[0];
        let id = &channel.id;
        assert!(same_destination(
            &current,
            id,
            &format!("{}/", channel.base_url)
        ));
        assert!(!same_destination(&current, "missing", &channel.base_url));
        for url in [
            "https://other.example/v1",
            "https://api.openai.com/v2",
            "https://api.openai.com:8443/v1",
        ] {
            assert!(!same_destination(&current, id, url));
        }
    }

    #[test]
    fn changing_a_saved_destination_needs_a_matching_secret_update() {
        let current = default_settings();
        let mut next = current.clone();
        next.channels[0].base_url = "https://other.example/v1".into();
        let mut change = ChannelSecretChange {
            channel_id: "unrelated".into(),
            secret: Some("replacement".into()),
        };
        let check = |change| validate_destinations(&current, &next, change, |_| Ok(true));
        assert!(check(None).is_err());
        assert!(check(Some(&change)).is_err());
        change.channel_id = next.channels[0].id.clone();
        assert!(validate_destinations(&current, &next, Some(&change), |_| Ok(true)).is_ok());
        assert!(validate_destinations(&current, &next, None, |_| Ok(false)).is_ok());
        assert!(
            validate_destinations(&current, &current, None, |_| panic!("unnecessary lookup"))
                .is_ok()
        );
        let mut removed = current.clone();
        removed.channels.clear();
        assert!(validate_destinations(&removed, &next, None, |_| Ok(true)).is_err());
    }
}
