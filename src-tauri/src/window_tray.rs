use tauri::{
    AppHandle, Manager, WebviewWindow, WindowEvent,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent},
};
use tauri_plugin_dialog::DialogExt;

const SHOW: &str = "xizhou.tray.show";
const QUIT: &str = "xizhou.tray.quit";

pub fn show_main(app: &AppHandle) -> Result<(), String> {
    let main = app.get_webview_window("main").ok_or("主窗口不可用")?;
    if main.is_minimized().map_err(|e| e.to_string())? {
        main.unminimize().map_err(|e| e.to_string())?;
    }
    main.show()
        .and_then(|()| main.set_focus())
        .map_err(|e| e.to_string())
}

pub(crate) fn restore(app: &AppHandle) {
    if let Err(error) = show_main(app) {
        eprintln!("显示栖舟失败：{error}");
    }
}

fn request_quit(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let result = app.state::<crate::AppServerState>().shutdown(|| {
            app.exit(0);
            Ok(())
        });
        if let Err(error) = result {
            restore(&app);
            app.dialog()
                .message(error)
                .title("暂时无法退出栖舟")
                .show(|_| {});
        }
    });
}

#[tauri::command]
pub fn quit_application(window: WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Err("只能从主窗口退出栖舟".into());
    }
    request_quit(window.app_handle());
    Ok(())
}

fn build_tray(main: &WebviewWindow) -> Result<TrayIcon, Box<dyn std::error::Error>> {
    let app = main.app_handle();
    let icon = app.default_window_icon().ok_or("缺少栖舟图标")?;
    let show = MenuItem::with_id(app, SHOW, "显示栖舟", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, QUIT, "退出栖舟", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quit])?;
    let tray = TrayIconBuilder::new()
        .icon(icon.clone())
        .tooltip("栖舟")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            SHOW => restore(app),
            QUIT => request_quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            ) {
                restore(tray.app_handle());
            }
        })
        .build(app)?;

    Ok(tray)
}

pub fn install(main: &WebviewWindow) {
    let tray = build_tray(main)
        .map_err(|error| eprintln!("系统托盘不可用：{error}"))
        .ok();
    let window = main.clone();
    main.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            // Explorer can be unavailable even after a successful tray build.
            let available = tray
                .as_ref()
                .is_some_and(|icon| matches!(icon.rect(), Ok(Some(_))));
            if available {
                match window.hide() {
                    Ok(()) => return,
                    Err(error) => eprintln!("隐藏主窗口失败：{error}"),
                }
            }
            if let Err(error) = window.minimize() {
                eprintln!("最小化主窗口失败：{error}");
            }
        }
    });
}
