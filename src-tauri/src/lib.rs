/// Forwards a chat request to the local Ollama server. Done in Rust because
/// Ollama's CORS check rejects the webview origin (http://tauri.localhost).
#[tauri::command]
async fn ollama_chat(body: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let resp = ureq::post("http://127.0.0.1:11434/api/chat")
            .set("Content-Type", "application/json")
            .timeout(std::time::Duration::from_secs(300))
            .send_string(&body);
        match resp {
            Ok(r) => r.into_string().map_err(|e| e.to_string()),
            // Ollama returns JSON like {"error":"model not found"}; pass it through to the UI.
            Err(ureq::Error::Status(_, r)) => r.into_string().map_err(|e| e.to_string()),
            Err(e) => Err(format!("Ollama not reachable: {e}")),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Opens a link in the default browser. Only Gemini and this app's GitHub
/// pages are allowed, so the webview cannot launch arbitrary URLs or programs.
#[tauri::command]
fn open_link(url: String) -> Result<(), String> {
    const ALLOWED: [&str; 3] = [
        "https://gemini.google.com/",
        "https://aistudio.google.com/",
        "https://github.com/Dekubi/Offline-Reviewer-App/",
    ];
    if !ALLOWED.iter().any(|p| url.starts_with(p))
        || url.chars().any(|c| c.is_whitespace() || c == '"')
    {
        return Err("link not allowed".into());
    }
    // shortcut: Windows-only opener (desktop target is Windows); use tauri-plugin-opener if macOS/Linux builds are added.
    std::process::Command::new("explorer")
        .arg(&url)
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![ollama_chat, open_link])
        .run(tauri::generate_context!())
        .expect("error while running Offline Reviewer desktop app");
}
