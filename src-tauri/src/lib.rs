mod app_server;
mod application_update;
#[cfg(windows)]
mod single_instance;
mod attachments;
mod builtin_skills;
mod catalog;
mod channel_probe;
mod codex_home;
mod config;
mod credentials;
mod desktop_pet;
mod mcp_credentials;
mod skill_files;
mod runtime;
mod workspace;
mod window_layout;
#[cfg(windows)]
mod window_icon;
#[cfg(windows)]
mod window_tray;

use app_server::AppServerState;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(windows)]
    let Some(activation) = single_instance::claim().expect("无法注册栖舟窗口唤醒事件") else {
        return;
    };
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(desktop_pet::init())
        .manage(AppServerState::default())
        .manage(application_update::DownloadState::default())
        .setup(move |app| {
            let window = app.get_webview_window("main").ok_or("主窗口不存在")?;
            #[cfg(windows)]
            window_icon::set_taskbar_icon(&window)?;
            window_layout::restore_to_monitor(&window).map_err(std::io::Error::other)?;
            window_layout::watch_monitor_changes(&window).map_err(std::io::Error::other)?;
            #[cfg(windows)]
            {
                window_tray::install(&window);
                single_instance::listen(app.handle().clone(), activation)?;
            }
            window.maximize()?;
            window.show()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            #[cfg(windows)]
            window_tray::quit_application,
            application_update::download_update,
            application_update::cancel_update,
            application_update::install_update,
            window_layout::toggle_window_maximized,
            app_server::app_server_send,
            app_server::app_server_start,
            app_server::app_server_stop,
            app_server::thread_title::generate_thread_title,
            attachments::save_pasted_image,
            codex_home::set_codex_home,
            codex_home::storage_info,
            codex_home::cleanup_storage,
            channel_probe::test_channel_connection,
            config::load_model_settings,
            config::save_model_settings,
            config::load_personalization_settings,
            config::save_personalization_settings,
            credentials::channel_secret_presence,
            mcp_credentials::save_mcp_secret,
            skill_files::install_local_skill,
            skill_files::uninstall_local_skill,
            builtin_skills::install_builtin_skill,
            builtin_skills::install_builtin_cs_docs,
            builtin_skills::install_builtin_amap,
            builtin_skills::install_builtin_project_docs,
            builtin_skills::install_builtin_project_doc_audit,
            builtin_skills::install_builtin_credentials,
            builtin_skills::builtin_skill_updates,
            builtin_skills::update_builtin_skill,
            workspace::get_default_project_directory,
            workspace::set_default_project_directory,
            workspace::reveal_path_in_explorer,
        ])
        .build(tauri::generate_context!())
        .expect("failed to build xizhou")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit)
                && let Err(error) = app.state::<AppServerState>().stop_on_exit()
            {
                eprintln!("退出时停止执行核心失败：{error}");
            }
        });
}
