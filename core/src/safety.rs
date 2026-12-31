// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! Is a file from the internet a book at all? Nothing in a book is ever started by Maqros, but a program that calls itself
//! a book must not come into the library: from there it could go further, to a folder or to a friend.
use crate::{Error, Result};
use std::fs::File;
use std::io::{BufReader, Read};
use std::path::Path;
use zip::ZipArchive;

/// The first letters of programs for Windows, Linux, macOS and Android, and of scripts.
const PROGRAMS: [&[u8]; 9] = [
    b"MZ",
    b"\x7fELF",
    b"\xfe\xed\xfa\xce",
    b"\xfe\xed\xfa\xcf",
    b"\xce\xfa\xed\xfe",
    b"\xcf\xfa\xed\xfe",
    b"\xca\xfe\xba\xbe",
    b"dex\n",
    b"#!",
];
const ENDINGS: [&str; 26] = [
    "exe", "dll", "scr", "com", "bat", "cmd", "msi", "msp", "ps1", "vbs", "vbe", "wsf", "hta", "lnk", "pif", "cpl", "reg",
    "jar", "apk", "dex", "sh", "so", "dylib", "app", "deb", "rpm",
];
const ZIPS: [&str; 5] = ["epub", "fb2.zip", "cbz", "docx", "odt"];
const MAX_FILES: usize = 200_000;

fn is_program(name: &str) -> bool {
    let name = name.trim_end_matches(['.', ' ']).to_lowercase();
    name.rsplit_once('.').is_some_and(|(_, ending)| ENDINGS.contains(&ending))
}

/// `format` is what the site has promised.
pub fn check_download(path: &Path, format: &str) -> Result<()> {
    let program = || Error::new(422, "there is a program inside this file, it was not added");
    let other = || Error::new(422, "the site has sent something else, not a book");
    let mut start = Vec::new();
    File::open(path)?.take(1024).read_to_end(&mut start)?;
    if PROGRAMS.iter().any(|program| start.starts_with(program)) {
        return Err(program());
    }
    if format == "pdf" && !start.windows(5).any(|part| part == b"%PDF-") {
        return Err(other());
    }
    if ZIPS.contains(&format) {
        let zip = ZipArchive::new(BufReader::new(File::open(path)?)).map_err(|_| other())?;
        if zip.len() > MAX_FILES {
            return Err(other());
        }
        // a name that can not be read is not from a book either
        let names = zip.file_names().collect::<std::result::Result<Vec<_>, _>>().map_err(|_| other())?;
        if names.iter().any(|name| is_program(name)) {
            return Err(program());
        }
        if format == "epub" && !names.iter().any(|name| name == "META-INF/container.xml") {
            return Err(other());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::check_download;
    use std::fs;
    use std::io::{Cursor, Write};
    use zip::{CompressionMethod, ZipWriter, write::SimpleFileOptions};

    fn zip(names: &[&str]) -> Vec<u8> {
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        for name in names {
            zip.start_file(*name, SimpleFileOptions::default().compression_method(CompressionMethod::Stored)).unwrap();
            zip.write_all(b"a").unwrap();
        }
        zip.finish().unwrap().into_inner()
    }

    #[test]
    fn a_program_is_not_a_book() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("0");
        let status = |data: &[u8], format| {
            fs::write(&path, data).unwrap();
            check_download(&path, format).map_err(|error| error.message)
        };
        let program = Err("there is a program inside this file, it was not added".to_string());
        let other = Err("the site has sent something else, not a book".to_string());
        assert_eq!(status(&zip(&["mimetype", "META-INF/container.xml", "text.xhtml"]), "epub"), Ok(()));
        assert_eq!(status(&zip(&["META-INF/container.xml", "OEBPS/Setup.EXE"]), "epub"), program);
        assert_eq!(status(&zip(&["META-INF/container.xml", "a.exe. "]), "epub"), program);
        assert_eq!(status(&zip(&["1.jpg"]), "cbz"), Ok(()));
        assert_eq!(status(&zip(&["1.jpg"]), "epub"), other);
        assert_eq!(status(b"MZ\x90\0", "epub"), program);
        assert_eq!(status(b"\x7fELF", "txt"), program);
        assert_eq!(status(b"<html>Please log in</html>", "epub"), other);
        assert_eq!(status(b"<html>Please log in</html>", "pdf"), other);
        assert_eq!(status(b"%PDF-1.7", "pdf"), Ok(()));
        assert_eq!(status(b"Once upon a time", "txt"), Ok(()));
    }
}
