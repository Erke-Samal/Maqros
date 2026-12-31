// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! maqros-import <folder from export.js> <data folder of the app>. Close the app first.
use maqros_core::{Library, Result};
use std::path::Path;
use std::process::ExitCode;

fn run(from: &str, to: &str) -> Result<()> {
    let report = Library::open(Path::new(to))?.import(Path::new(from))?;
    println!("books: {}, notes: {}, words: {}, days: {}", report.books, report.notes, report.words, report.days);
    Ok(())
}

fn main() -> ExitCode {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let [from, to] = args.as_slice() else {
        eprintln!("maqros-import <folder from export.js> <data folder of the app>");
        return ExitCode::FAILURE;
    };
    match run(from, to) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("nothing was moved: {error}");
            ExitCode::FAILURE
        }
    }
}
