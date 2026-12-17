use tauri::{
    AppHandle, Manager, WebviewWindow, WindowEvent,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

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

fn restore(app: &AppHandle) {
    if let Err(error) = show_main(app) {
        eprintln!("显示栖舟失败：{error}");
    }
}

pub fn install(main: &WebviewWindow) -> Result<(), Box<dyn std::error::Error>> {
    let app = main.app_handle();
    let icon = app.default_window_icon().ok_or("缺少栖舟图标")?;
    let show = MenuItem::with_id(app, SHOW, "显示栖舟", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, QUIT, "退出栖舟", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quit])?;
    TrayIconBuilder::new()
        .icon(icon.clone())
        .tooltip("栖舟")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            SHOW => restore(app),
            QUIT => app.exit(0),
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

    // Only intercept the main window, and only after a restore path exists.
    let window = main.clone();
    main.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            if let Err(error) = window.hide() {
                eprintln!("隐藏主窗口失败：{error}");
            }
        }
    });
    Ok(())
}
