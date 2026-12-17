use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use windows::{
    Win32::{
        Foundation::{ERROR_ALREADY_EXISTS, GetLastError, HANDLE, WAIT_OBJECT_0},
        System::Threading::{CreateEventW, INFINITE, SetEvent, WaitForSingleObject},
    },
    core::{PCWSTR, w},
};

// The bundle identifier also owns existing settings. Keep the instance key
// separate so debug builds never activate the installed app or move its data.
const DEBUG: PCWSTR = w!("Local\\xizhou.debug.activate");
const RELEASE: PCWSTR = w!("Local\\xizhou.release.activate");

pub fn claim() -> windows::core::Result<Option<OwnedHandle>> {
    claim_event(if cfg!(debug_assertions) {
        DEBUG
    } else {
        RELEASE
    })
}

fn claim_event(name: PCWSTR) -> windows::core::Result<Option<OwnedHandle>> {
    // Auto-reset also remembers a launch while the first WebView is starting.
    let event = unsafe { CreateEventW(None, false, false, name)? };
    let existing = unsafe { GetLastError() } == ERROR_ALREADY_EXISTS;
    let owner = unsafe { OwnedHandle::from_raw_handle(event.0) };
    if existing {
        unsafe { SetEvent(event)? };
        return Ok(None);
    }
    Ok(Some(owner))
}

pub fn listen(app: tauri::AppHandle, event: OwnedHandle) -> std::io::Result<()> {
    // One process-lifetime wait, no polling and no command-line forwarding.
    std::thread::Builder::new()
        .name("activate".into())
        .spawn(move || {
            let handle = HANDLE(event.as_raw_handle());
            while unsafe { WaitForSingleObject(handle, INFINITE) } == WAIT_OBJECT_0 {
                super::window_tray::restore(&app);
            }
            eprintln!("等待窗口唤醒失败：{}", std::io::Error::last_os_error());
        })?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::Foundation::WAIT_TIMEOUT;

    #[test]
    fn activation_survives_startup_and_releases_after_exit() {
        let name = w!("Local\\xizhou.test.activate");
        let owner = claim_event(name).unwrap().unwrap();
        assert!(claim_event(name).unwrap().is_none());
        let handle = HANDLE(owner.as_raw_handle());
        assert_eq!(unsafe { WaitForSingleObject(handle, 0) }, WAIT_OBJECT_0);
        assert_eq!(unsafe { WaitForSingleObject(handle, 0) }, WAIT_TIMEOUT);
        drop(owner);
        assert!(claim_event(name).unwrap().is_some());
    }
}
