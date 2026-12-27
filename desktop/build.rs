// SPDX-License-Identifier: AGPL-3.0-or-later
// every command here is closed until capabilities/main.json opens it for the main window
const COMMANDS: &[&str] = &[
    "books",
    "book",
    "add_book",
    "edit_book",
    "set_favorite",
    "save_progress",
    "delete_book",
    "books_to_index",
    "index_book",
    "find_in_books",
    "read_part",
    "set_cover",
    "books_folder",
    "choose_books_folder",
    "reset_books_folder",
    "new_files",
    "is_new_file",
    "read_new_file",
    "add_file",
    "notes",
    "add_note",
    "edit_note",
    "delete_note",
    "words",
    "add_word",
    "edit_word",
    "delete_word",
    "add_time",
    "stats",
    "quotes_deck",
    "words_deck",
    "open_card",
    "save_file",
    "open_url",
    "copy_text",
    "opened_link",
    "close_window",
    "goodbye",
];

fn main() {
    let manifest = tauri_build::AppManifest::new().commands(COMMANDS);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest)).expect("tauri build");
}
