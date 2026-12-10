// Xizhou is a desktop GUI in both debug and release builds.
#![cfg_attr(windows, windows_subsystem = "windows")]

fn main() {
    xizhou_lib::run()
}
