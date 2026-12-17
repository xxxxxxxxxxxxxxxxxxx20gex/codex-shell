use tauri::WebviewWindow;

#[tauri::command]
pub(super) async fn show_menu(
    window: WebviewWindow,
    keyboard: bool,
    can_change: bool,
    pinned: Option<bool>,
) -> Result<Option<&'static str>, String> {
    if window.label() != super::PET {
        return Err("仅悬浮窗可打开桌宠菜单".into());
    }
    #[cfg(windows)]
    {
        let (tx, mut rx) = tauri::async_runtime::channel(1);
        let owner = window.clone();
        window
            .run_on_main_thread(move || {
                // Closing the webview can drop the pending command while the menu is up.
                let _ = tx.try_send(popup(owner, keyboard, can_change, pinned));
            })
            .map_err(|e| e.to_string())?;
        rx.recv().await.ok_or("桌宠菜单未返回")?
    }
    #[cfg(not(windows))]
    {
        Err("桌宠菜单仅支持 Windows".into())
    }
}

#[cfg(windows)]
fn popup(
    window: WebviewWindow,
    keyboard: bool,
    can_change: bool,
    pinned: Option<bool>,
) -> Result<Option<&'static str>, String> {
    use tauri::Manager;
    use windows::{
        Win32::{
            Foundation::{POINT, RECT},
            UI::WindowsAndMessaging::{
                AppendMenuW, CreatePopupMenu, DestroyMenu, GetCursorPos, GetWindowRect, MF_GRAYED,
                MF_SEPARATOR, MF_STRING, TPM_NONOTIFY, TPM_RETURNCMD, TrackPopupMenu,
            },
        },
        core::{PCWSTR, w},
    };

    let hwnd = window.hwnd().map_err(|e| e.to_string())?;
    // Use the owning UI thread and return a single selection, not a global menu event.
    // The popup owns no submenus; release it on cancellation and construction errors too.
    let choice = unsafe {
        let mut point = POINT::default();
        if keyboard {
            let mut rect = RECT::default();
            GetWindowRect(hwnd, &mut rect).map_err(|e| e.to_string())?;
            point.x = rect.left.midpoint(rect.right);
            point.y = rect.top.midpoint(rect.bottom);
        } else {
            GetCursorPos(&mut point).map_err(|e| e.to_string())?;
        }
        let menu = CreatePopupMenu().map_err(|e| e.to_string())?;
        let build = || -> windows::core::Result<()> {
            let flags = if can_change { MF_STRING } else { MF_GRAYED };
            AppendMenuW(menu, flags, 1, w!("换个动作"))?;
            if let Some(locked) = pinned {
                let text = if locked {
                    w!("恢复自动切换")
                } else {
                    w!("固定当前动作")
                };
                AppendMenuW(menu, MF_STRING, 2, text)?;
            }
            AppendMenuW(menu, MF_SEPARATOR, 0, PCWSTR::null())?;
            AppendMenuW(menu, MF_STRING, 3, w!("显示栖舟"))?;
            AppendMenuW(menu, MF_STRING, 4, w!("关闭桌宠"))
        };
        let result = build().map(|()| {
            TrackPopupMenu(
                menu,
                TPM_RETURNCMD | TPM_NONOTIFY,
                point.x,
                point.y,
                None,
                hwnd,
                None,
            )
            .0
        });
        DestroyMenu(menu).map_err(|e| e.to_string())?;
        result.map_err(|e| e.to_string())?
    };
    match choice {
        1 => Ok(Some("change")),
        2 => Ok(Some(if pinned == Some(true) {
            "resume"
        } else {
            "pin"
        })),
        3 => {
            let main = window.get_webview_window("main").ok_or("主窗口不可用")?;
            if main.is_minimized().map_err(|e| e.to_string())? {
                main.unminimize().map_err(|e| e.to_string())?;
            }
            main.show()
                .and_then(|()| main.set_focus())
                .map_err(|e| e.to_string())?;
            Ok(None)
        }
        4 => Ok(Some("close")),
        _ => Ok(None),
    }
}
