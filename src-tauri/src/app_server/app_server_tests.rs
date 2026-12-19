use super::app_server_arguments;
use crate::config::{
    Channel, ChannelCatalog, ChannelConversationSettings, VENDOR_DEEPSEEK, VENDOR_OPENAI,
};
use std::path::Path;

#[test]
fn shutdown_never_waits_for_storage_or_core_and_can_retry() {
    let state = super::AppServerState::default();
    let storage = state.active().unwrap();
    assert!(state.shutdown(|| panic!("busy storage")).is_err());
    drop(storage);
    state
        .while_stopped(|| {
            assert!(state.shutdown(|| panic!("busy session")).is_err());
            Ok(())
        })
        .unwrap();
    assert!(state.shutdown(|| Err("installer failed".into())).is_err());
    state
        .shutdown(|| {
            assert!(state.active().is_err());
            Ok(())
        })
        .unwrap();
    assert!(state.active().is_err());
    assert!(state.shutdown(|| panic!("second shutdown")).is_err());
}

#[cfg(windows)]
#[test]
fn installer_runs_only_after_child_exit() {
    use std::os::windows::io::{AsHandle, AsRawHandle};
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};
    use windows::Win32::{
        Foundation::{HANDLE, WAIT_OBJECT_0},
        System::Threading::WaitForSingleObject,
    };

    let state = super::AppServerState::default();
    let mut child = Command::new("cmd.exe")
        .args(["/D", "/Q", "/K"])
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .creation_flags(super::CREATE_NO_WINDOW)
        .spawn()
        .unwrap();
    let handle = child.as_handle().try_clone_to_owned().unwrap();
    *state.session.lock().unwrap() = Some(super::AppServerSession {
        stdin: child.stdin.take().unwrap(),
        child,
        channel: channel(
            VENDOR_OPENAI,
            "https://example.invalid",
            ChannelConversationSettings::default(),
        ),
        _startup_dir: None,
        bridge: None,
    });
    state
        .shutdown(|| {
            assert_eq!(
                unsafe { WaitForSingleObject(HANDLE(handle.as_raw_handle()), 0) },
                WAIT_OBJECT_0
            );
            Ok(())
        })
        .unwrap();
}

fn channel(vendor: &str, base_url: &str, conversation: ChannelConversationSettings) -> Channel {
    Channel {
        id: format!("{vendor}-00000001"),
        vendor: vendor.to_string(),
        name: "渠道".to_string(),
        base_url: base_url.to_string(),
        catalog: ChannelCatalog::VendorDefault,
        conversation,
    }
}

#[test]
fn native_routes_do_not_require_a_bridge_and_mixed_routes_do_not_fall_back() {
    use crate::config::gateway::{ModelRoute, Protocol};
    let mut channel = channel(VENDOR_OPENAI, "https://example.invalid/v1", ChannelConversationSettings::default());
    let launch = |channel: &Channel| super::bridge::Bridge::launch(Path::new("missing-bridge.invalid"), channel, "fixture");
    assert!(launch(&channel).unwrap().is_none());
    let native = ModelRoute {id:"a".into(), protocol:Protocol::Responses};
    channel.catalog = ChannelCatalog::Gateway {models:vec![native.clone()]};
    assert!(launch(&channel).unwrap().is_none());
    channel.catalog = ChannelCatalog::Gateway {models:vec![native, ModelRoute{id:"b".into(), protocol:Protocol::Chat}]};
    assert!(launch(&channel).is_err());
    let args = app_server_arguments(&channel, None, None, Some("http://127.0.0.1:12345/v1")).unwrap().join(" ");
    assert!(!args.contains("example.invalid"));
    assert!(args.contains("request_max_retries=0") && args.contains("stream_max_retries=0"));
}

#[test]
fn builds_environment_authenticated_gateway_provider() {
    let channel = channel(
        VENDOR_OPENAI,
        "https://gateway.example/v1",
        ChannelConversationSettings {
            model_id: Some("model-id".to_string()),
            ..ChannelConversationSettings::default()
        },
    );

    let arguments = app_server_arguments(&channel, None, Some("\"model-id\""), None)
        .expect("gateway arguments should be encoded");

    assert_eq!(
        arguments,
        vec![
            "app-server",
            "--stdio",
            "-c",
            "features.code_mode_host=true",
            "-c",
            "features.background_paginated_rollout_migration=true",
            #[cfg(windows)]
            "-c",
            #[cfg(windows)]
            "features.prefer_mxc=true",
            "-c",
            "model=\"model-id\"",
            "-c",
            "model_provider=\"codex_shell_gateway\"",
            "-c",
            "model_providers.codex_shell_gateway.name=\"xizhou Gateway\"",
            "-c",
            "model_providers.codex_shell_gateway.base_url=\"https://gateway.example/v1\"",
            "-c",
            "model_providers.codex_shell_gateway.wire_api=\"responses\"",
            "-c",
            "model_providers.codex_shell_gateway.env_key=\"OPENAI_API_KEY\"",
            "-c",
            "model_providers.codex_shell_gateway.requires_openai_auth=false",
            "-c",
            "service_tier=\"default\"",
        ]
    );
}

#[test]
fn omits_the_model_override_when_the_channel_has_no_default_model() {
    let channel = channel(
        VENDOR_OPENAI,
        "https://gateway.example/v1",
        ChannelConversationSettings::default(),
    );

    let arguments =
        app_server_arguments(&channel, None, None, None).expect("arguments should be encoded");

    assert!(!arguments.iter().any(|argument| argument.starts_with("model=")));
    assert_eq!(
        arguments[0..4],
        [
            "app-server".to_string(),
            "--stdio".to_string(),
            "-c".to_string(),
            "features.code_mode_host=true".to_string(),
        ]
    );
}

#[test]
fn injects_the_deepseek_catalog_and_disables_web_search() {
    let channel = channel(
        VENDOR_DEEPSEEK,
        "https://api.deepseek.com",
        ChannelConversationSettings {
            model_id: Some("deepseek-flash".to_string()),
            ..ChannelConversationSettings::default()
        },
    );

    let arguments = app_server_arguments(
        &channel,
        Some(Path::new("C:/data/deepseek-models.json")),
        Some("\"deepseek-flash\""),
        None,
    )
    .expect("deepseek arguments should be encoded");

    #[cfg(windows)]
    assert!(arguments.windows(2).any(|pair| pair == ["-c", "features.prefer_mxc=true"]));
    assert!(!arguments.iter().any(|arg| arg.starts_with("windows.sandbox=")));

    assert!(
        arguments.contains(&"model_catalog_json=\"C:/data/deepseek-models.json\"".to_string()),
        "catalog path must be injected: {arguments:?}"
    );
    assert!(
        arguments.contains(&"web_search=\"disabled\"".to_string()),
        "deepseek must disable the built-in web search: {arguments:?}"
    );
}

#[test]
fn keeps_openai_on_the_core_catalog_and_web_search() {
    let channel = channel(
        VENDOR_OPENAI,
        "https://api.openai.com/v1",
        ChannelConversationSettings::default(),
    );

    let arguments =
        app_server_arguments(&channel, None, None, None).expect("arguments should be encoded");

    assert!(!arguments.iter().any(|argument| argument.starts_with("web_search=")));
    assert!(!arguments.iter().any(|argument| argument.starts_with("model_catalog_json=")));
}

#[test]
fn includes_explicit_model_parameters() {
    let channel = channel(
        VENDOR_OPENAI,
        "https://gateway.example/v1",
        ChannelConversationSettings {
            model_id: Some("model-id".to_string()),
            reasoning_effort: Some("high".to_string()),
            reasoning_summary: Some("detailed".to_string()),
            verbosity: Some("medium".to_string()),
            service_tier: "priority".to_string(),
        },
    );

    let arguments = app_server_arguments(&channel, None, Some("\"model-id\""), None)
        .expect("model arguments should be encoded");

    assert!(arguments.ends_with(&[
        "-c".to_string(),
        "model_reasoning_effort=high".to_string(),
        "-c".to_string(),
        "model_reasoning_summary=detailed".to_string(),
        "-c".to_string(),
        "model_verbosity=medium".to_string(),
        "-c".to_string(),
        "service_tier=\"priority\"".to_string(),
    ]));
}
