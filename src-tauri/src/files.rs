//! Saving attachments to the Downloads folder.

use std::fs::OpenOptions;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, ipc::InvokeBody, ipc::Request};

/// Receives the raw bytes as body and the URL-encoded file name as header.
#[tauri::command]
pub async fn save_download(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected raw bytes".into());
    };
    let name = request
        .headers()
        .get("x-file-name")
        .and_then(|value| value.to_str().ok())
        .map(|value| safe_name(&decode(value)))
        .ok_or("missing file name")?;
    let folder = app.path().download_dir().map_err(|e| e.to_string())?;
    write_unique(&folder, &name, bytes).map_err(|e| e.to_string())?;
    Ok(())
}

/// Reverses `encodeURIComponent`.
fn decode(value: &str) -> String {
    url::form_urlencoded::parse(value.as_bytes()).map(|(name, _)| name.into_owned()).next().unwrap_or_default()
}

/// Attachment names come from other people: keep only a plain, visible file name.
fn safe_name(name: &str) -> String {
    let clean: String = name
        .chars()
        .map(|c| if c.is_control() || r#"/\:*?"<>|"#.contains(c) { '_' } else { c })
        .collect();
    let clean = clean.trim().trim_start_matches('.').trim_end_matches('.');
    if clean.is_empty() { "file".into() } else { clean.into() }
}

/// Never overwrites: "a.txt" becomes "a (1).txt" if it exists.
fn write_unique(folder: &Path, name: &str, bytes: &[u8]) -> std::io::Result<PathBuf> {
    let (stem, extension) = match name.rsplit_once('.') {
        Some((stem, extension)) if !stem.is_empty() => (stem, format!(".{extension}")),
        _ => (name, String::new()),
    };
    let mut path = folder.join(name);
    for n in 1.. {
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut file) => {
                file.write_all(bytes)?;
                break;
            }
            Err(error) if error.kind() == ErrorKind::AlreadyExists => {
                path = folder.join(format!("{stem} ({n}){extension}"));
            }
            Err(error) => return Err(error),
        }
    }
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_cannot_escape_the_folder() {
        assert_eq!(safe_name("../../etc/passwd"), "_.._etc_passwd");
        assert_eq!(safe_name(".zshrc"), "zshrc");
        assert_eq!(safe_name("..."), "file");
        assert_eq!(safe_name("Übersicht 2026.pdf"), "Übersicht 2026.pdf");
    }

    #[test]
    fn names_are_decoded() {
        assert_eq!(decode("%C3%9Cbersicht%20a%2Bb%26c%3D1.pdf"), "Übersicht a+b&c=1.pdf");
    }

    #[test]
    fn existing_files_are_kept() {
        let folder = std::env::temp_dir().join(format!("hakito-files-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let first = write_unique(&folder, "a.txt", b"1").unwrap();
        let second = write_unique(&folder, "a.txt", b"2").unwrap();
        assert_eq!(std::fs::read(first).unwrap(), b"1");
        assert!(second.ends_with("a (1).txt"));
        std::fs::remove_dir_all(folder).unwrap();
    }
}
