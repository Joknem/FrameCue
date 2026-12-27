#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod vision;
use std::{fs, io::Write, path::Path};
use tauri_plugin_fs::FsExt;

// Only write a companion file inside a folder the user selected. Never replace
// another editor's data, a symlink or a sidecar changed since we read it.
fn persist(source: &Path, text: &str, previous: Option<&str>) -> Result<(), String> {
    let fail = |e: std::io::Error| e.to_string();
    let parent = source.parent().ok_or("Invalid folder")?;
    let name = source
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or("Invalid file")?;
    let sidecar = parent.join(format!("{name}.framecue.json"));
    let meta = fs::symlink_metadata(source).map_err(fail)?;
    if !meta.is_file() || text.len() > 65536 {
        return Err("Invalid photo or edit".into());
    }
    let doc: serde_json::Value = serde_json::from_str(text).map_err(|e| e.to_string())?;
    if doc["format"] != "FrameCue"
        || !matches!(doc["version"].as_u64(), Some(1..=4))
        || doc["source"]["name"] != name
        || doc["bytes"] != meta.len()
        || !doc["edit"].is_object()
    {
        return Err("Mismatched edit".into());
    }
    if let Some(old) = previous {
        let info = fs::symlink_metadata(&sidecar).map_err(fail)?;
        if !info.is_file()
            || info.len() > 65536
            || fs::read_to_string(&sidecar).map_err(fail)? != old
        {
            return Err("Sidecar changed".into());
        }
        let earlier: serde_json::Value = serde_json::from_str(old).map_err(|e| e.to_string())?;
        if earlier["format"] != "FrameCue"
            || !matches!(earlier["version"].as_u64(), Some(1..=4))
            || earlier["source"] != doc["source"]
        {
            return Err("Unrecognized sidecar".into());
        }
    }
    let mut temp = tempfile::NamedTempFile::new_in(parent).map_err(fail)?;
    temp.write_all(text.as_bytes()).map_err(fail)?;
    temp.as_file().sync_all().map_err(fail)?;
    if previous.is_some() {
        temp.persist(sidecar).map_err(|e| e.to_string())?;
    } else {
        temp.persist_noclobber(sidecar).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn save_companion(
    app: tauri::AppHandle,
    path: String,
    text: String,
    previous: Option<String>,
) -> Result<(), String> {
    let source = Path::new(&path);
    if !app.fs_scope().is_allowed(source)
        || !app.fs_scope().is_allowed(format!("{path}.framecue.json"))
    {
        return Err("Outside selected folder".into());
    }
    persist(source, &text, previous.as_deref())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .manage(vision::Pending::default())
        .invoke_handler(tauri::generate_handler![
            save_companion,
            vision::analyze_preview,
            vision::cancel_vision
        ])
        .run(tauri::generate_context!())
        .expect("Could not start FrameCue");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sidecars_never_replace_photos_or_unseen_edits() {
        let dir = tempfile::tempdir().unwrap();
        let image = dir.path().join("IMG.CR3");
        let record = dir.path().join("IMG.CR3.framecue.json");
        fs::write(&image, b"photo").unwrap();
        let doc =
            r#"{"format":"FrameCue","version":1,"source":{"name":"IMG.CR3"},"bytes":5,"edit":{}}"#;
        persist(&image, doc, None).unwrap();
        assert!(persist(&image, doc, None).is_err());
        let next = doc.replace("\"version\":1", "\"version\":2");
        let styled = doc.replace("\"version\":1", "\"version\":4");
        let unknown = doc.replace("\"version\":1", "\"version\":5");
        assert!(persist(&image, &unknown, Some(doc)).is_err());
        persist(&image, &next, Some(doc)).unwrap();
        assert!(persist(&image, doc, Some(doc)).is_err());
        let color = doc.replace("\"version\":1", "\"version\":3");
        persist(&image, &color, Some(&next)).unwrap();
        assert!(persist(&image, &unknown, Some(&color)).is_err());
        persist(&image, &styled, Some(&color)).unwrap();
        persist(&image, &color, Some(&styled)).unwrap();
        assert_eq!(fs::read_to_string(record).unwrap(), color);
        assert_eq!(fs::read(image).unwrap(), b"photo");
    }
}
