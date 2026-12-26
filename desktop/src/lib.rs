// SPDX-License-Identifier: AGPL-3.0-or-later

pub fn run() {
    tauri::Builder::default().run(tauri::generate_context!()).expect("the window did not open");
}
