//! 独立加密备份的 Tauri 命令入口，负责调用备份创建与解密读取。
use crate::encrypted_backup::{create_backup, open_backup};
use serde::Serialize;

#[derive(Serialize)]
pub(crate) struct BackupPreview {
    vault: String,
    settings: Option<String>,
}

// These commands only transform validated in-memory content. All file access
// remains restricted to the paths selected in the native file dialogs.
#[tauri::command]
pub(crate) async fn create_encrypted_backup(
    vault_content: String,
    password: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || create_backup(&vault_content, &password))
        .await
        .map_err(|_| "加密备份任务未能完成".to_string())?
}

#[tauri::command]
pub(crate) async fn open_encrypted_backup(
    content: String,
    password: String,
) -> Result<BackupPreview, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let decoded = open_backup(&content, &password)?;
        Ok(BackupPreview {
            vault: decoded.vault,
            settings: decoded.settings,
        })
    })
    .await
    .map_err(|_| "备份读取任务未能完成".to_string())?
}
