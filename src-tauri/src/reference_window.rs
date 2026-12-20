//! A reference window owns no server, settings, history or quit checkpoint.
//! Its only input is a private page stream from the main reader.
use std::sync::atomic::{AtomicUsize, Ordering};
use tauri::{Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const PREFIX: &str = "reference-";
const LIMIT: usize = 4;
static EPOCH: AtomicUsize = AtomicUsize::new(0);
static OPENING: std::sync::Mutex<()> = std::sync::Mutex::new(());

type Request = tauri::ipc::Invoke<tauri::Wry>;
pub fn main_only(
    dispatch: impl Fn(Request) -> bool + Send + Sync + 'static,
) -> impl Fn(Request) -> bool + Send + Sync + 'static {
    move |request: Request| request.message.webview().label() == "main" && dispatch(request)
}

fn label(ticket: &str) -> Result<String, String> {
    let id = uuid::Uuid::parse_str(ticket).map_err(|_| "Invalid window token")?;
    if id.to_string() != ticket || id.get_version_num() != 4 {
        return Err("Invalid window token".into());
    }
    Ok(format!("{PREFIX}{id}"))
}

pub fn is_reference(label: &str) -> bool {
    label.starts_with(PREFIX)
}

// Revoke the document even when the platform cannot destroy a window.
// Never let one stale handle prevent the other windows from closing.
fn retire(window: &WebviewWindow) -> bool {
    let _ = window.hide();
    let _ = window.eval("window.dispatchEvent(new Event('yomikura-retire'))");
    window.destroy().is_ok()
        || window
            .app_handle()
            .get_webview_window(window.label())
            .is_none()
}

pub fn close_all(app: &tauri::AppHandle) -> Result<(), String> {
    EPOCH.fetch_add(1, Ordering::AcqRel);
    let mut closed = true;
    for (name, window) in app.webview_windows() {
        if is_reference(&name) {
            closed &= retire(&window);
        }
    }
    if closed {
        Ok(())
    } else {
        Err("Could not close every reference window".into())
    }
}

#[tauri::command]
pub async fn close_reference(window: WebviewWindow, ticket: String) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Only the reader may close a reference".into());
    }
    if let Some(child) = window.get_webview_window(&label(&ticket)?) {
        if !retire(&child) {
            return Err("Could not close the reference window".into());
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn open_reference(window: WebviewWindow, ticket: String) -> Result<(), String> {
    let name = label(&ticket)?;
    if window.label() != "main" || !cfg!(windows) {
        return Err("Unavailable here".into());
    }
    let app = window.app_handle().clone();
    let state = app.state::<crate::desktop_preferences::DesktopState>();
    let _reservation = OPENING
        .try_lock()
        .map_err(|_| "A window is already opening")?;
    let epoch = EPOCH.load(Ordering::Acquire);
    let allowed = || {
        epoch == EPOCH.load(Ordering::Acquire)
            && window.is_visible().unwrap_or(false)
            && crate::desktop_preferences::references_allowed(&state)
    };
    if !allowed() {
        return Err("Locked".into());
    }
    let origin = window.url().map_err(|_| "No app origin")?.origin();
    if app
        .webview_windows()
        .keys()
        .filter(|label| is_reference(label))
        .count()
        >= LIMIT
    {
        return Err("Window limit".into());
    }
    let child = WebviewWindowBuilder::new(&app, &name, WebviewUrl::App("reference.html".into()))
        .title("Yomikura")
        .visible(false)
        .inner_size(960., 820.)
        .disable_drag_drop_handler()
        .content_protected(true)
        .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
        .on_navigation(move |url| {
            url.origin() == origin && url.path() == "/reference.html" && url.query().is_none()
        })
        .initialization_script(format!("window.__yomiReference='{ticket}';"))
        .build()
        .map_err(|_| "Could not create reference")?;
    let parent = window.clone();
    child.on_window_event(move |event|{
        if matches!(event,tauri::WindowEvent::Destroyed) {
            // The label parser admits only a canonical, randomly generated UUID.
            let _=parent.eval(&format!("window.dispatchEvent(new CustomEvent('yomikura-reference-closed',{{detail:'{ticket}'}}))"));
        }
    });
    crate::window_layout::install_resize_floor(&child);
    if !allowed()
        || crate::window_layout::fit_initial_window(&child).is_err()
        || child.show().is_err()
    {
        retire(&child);
        return Err("Window unavailable".into());
    }
    let _ = child.set_focus();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reference_labels_are_opaque_and_separate_from_main() {
        let id = uuid::Uuid::new_v4().to_string();
        assert!(is_reference(&label(&id).unwrap()));
        for bad in [
            "main",
            "../index.html",
            "1",
            "00000000-0000-0000-0000-000000000000",
            &id.to_uppercase(),
        ] {
            assert!(label(bad).is_err());
        }
    }
}
