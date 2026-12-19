use crate::desktop_launch::Destination;
use crate::desktop_preferences::DesktopState;
use std::sync::atomic::Ordering;
use tauri::Manager;

#[derive(Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Chapters,
    LibraryProgress,
    LibraryDone,
    LibraryError,
    DownloadProgress,
    DownloadDone,
    DownloadError,
    Backup,
    Sync,
    Test,
}

impl Kind {
    fn content(self, server: bool) -> (&'static str, &'static str, Destination) {
        let download = if server { "server" } else { "device" };
        let target = if server {
            Destination::Notification("serverqueue")
        } else {
            Destination::Notification("downloads")
        };
        match self {
            Self::Chapters => (
                "chapters",
                "New unread chapters are available.",
                Destination::Notification("updates"),
            ),
            Self::LibraryProgress => (
                "library",
                "Checking your library",
                Destination::Notification("updates"),
            ),
            Self::LibraryDone => (
                "library",
                "Library check finished.",
                Destination::Notification("updates"),
            ),
            Self::LibraryError => (
                "library",
                "Your library check needs attention.",
                Destination::Notification("updates"),
            ),
            Self::DownloadProgress => (
                download,
                if server {
                    "Downloading on the server"
                } else {
                    "Saving on this device"
                },
                target,
            ),
            Self::DownloadDone => (
                download,
                if server {
                    "Download saved on the server."
                } else {
                    "Download saved on this device."
                },
                target,
            ),
            Self::DownloadError => (download, "A download needs attention.", target),
            Self::Backup => (
                "backup",
                "A backup needs attention.",
                Destination::Notification("backupsettings"),
            ),
            Self::Sync => (
                "sync",
                "Your reading progress or tracker needs review.",
                Destination::Notification("library"),
            ),
            Self::Test => (
                "test",
                "Notifications are ready. Open notification settings.",
                Destination::Notification("noticesettings"),
            ),
        }
    }
    fn xml(self, server: bool, discreet: bool, percent: Option<u8>) -> String {
        let (_, text, _) = self.content(server);
        let progress = matches!(self, Self::LibraryProgress | Self::DownloadProgress);
        let body = if discreet && !matches!(self, Self::Test) {
            "Open Yomikura to review activity."
        } else {
            text
        };
        let bar = if progress && !discreet {
            let value = percent
                .filter(|v| *v <= 100)
                .map(|v| (f32::from(v) / 100.0).to_string())
                .unwrap_or_else(|| "indeterminate".into());
            format!(r#"<progress value="{value}" status="{text}"/>"#)
        } else {
            String::new()
        };
        let audio = if progress {
            r#"<audio silent="true"/>"#
        } else {
            ""
        };
        format!(
            r#"<toast><visual><binding template="ToastGeneric"><text>Yomikura</text><text>{body}</text>{bar}</binding></visual>{audio}</toast>"#
        )
    }
}

#[cfg(windows)]
mod platform {
    use super::*;
    use std::sync::{atomic::AtomicBool, Arc};
    use windows::{
        core::{IInspectable, Result, HSTRING},
        Data::Xml::Dom::XmlDocument,
        Foundation::TypedEventHandler,
        UI::Notifications::{
            NotificationSetting, ToastNotification, ToastNotificationManager, ToastNotifier,
        },
    };
    const ID: &str = "app.yomikura";
    const GROUP: &str = "reading";
    fn notifier() -> Result<ToastNotifier> {
        ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(ID))
    }
    pub fn permission() -> &'static str {
        let Ok(n) = notifier() else {
            return "unavailable";
        };
        match n.Setting() {
            Ok(NotificationSetting::Enabled) => "granted",
            Ok(_) => "denied",
            // A newly installed shortcut can have no per-app settings entry yet.
            // Do not treat other failures or an explicit block as unconfigured.
            Err(e) if e.code().0 == 0x80070490u32 as i32 => "default",
            Err(_) => "unavailable",
        }
    }
    // Hold the event source until the notification is replaced or cleared.
    // Only the seven fixed tags below can ever occupy a slot.
    static ACTIVE: std::sync::LazyLock<
        std::sync::Mutex<
            std::collections::HashMap<&'static str, (ToastNotification, i64, Arc<AtomicBool>)>,
        >,
    > = std::sync::LazyLock::new(Default::default);
    pub fn show(
        app: tauri::AppHandle,
        kind: Kind,
        server: bool,
        percent: Option<u8>,
        discreet: bool,
    ) -> Result<()> {
        let (slot, _, destination) = kind.content(server);
        let xml = XmlDocument::new()?;
        xml.LoadXml(&HSTRING::from(kind.xml(server, discreet, percent)))?;
        let toast = ToastNotification::CreateToastNotification(&xml)?;
        toast.SetGroup(&HSTRING::from(GROUP))?;
        toast.SetTag(&HSTRING::from(slot))?;
        toast.SetExpiresOnReboot(true)?;
        if matches!(kind, Kind::LibraryProgress | Kind::DownloadProgress) {
            toast.SetSuppressPopup(true)?;
        }
        let live = Arc::new(AtomicBool::new(true));
        let activation = live.clone();
        let token = toast.Activated(&TypedEventHandler::<ToastNotification, IInspectable>::new(
            move |_, _| {
                let handle = app.clone();
                let route = destination.clone();
                let valid = activation.clone();
                let _ = app.run_on_main_thread(move || {
                    if !valid.load(Ordering::Acquire) {
                        return;
                    }
                    let locked = handle
                        .state::<DesktopState>()
                        .locked
                        .load(Ordering::Acquire);
                    crate::desktop_launch::show_main_window(&handle, (!locked).then_some(route));
                });
                Ok(())
            },
        ))?;
        let mut active = ACTIVE.lock().unwrap_or_else(|e| e.into_inner());
        notifier()?.Show(&toast)?;
        if let Some((prev, id, previous)) = active.insert(slot, (toast, token, live)) {
            previous.store(false, Ordering::Release);
            let _ = prev.RemoveActivated(id);
        }
        Ok(())
    }
    #[test]
    #[ignore = "Sends a silent notification under the installed Yomikura identity"]
    fn local_windows_history_round_trip() -> Result<()> {
        use windows::Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED};
        unsafe { RoInitialize(RO_INIT_MULTITHREADED)? };
        struct Apartment;
        impl Drop for Apartment {
            fn drop(&mut self) {
                unsafe { RoUninitialize() }
            }
        }
        let _apartment = Apartment;
        unsafe {
            windows::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID(windows::core::w!(
                "app.yomikura"
            ))?
        };
        println!("Notifier creation {:?}", notifier().map(|_| "created"));
        println!(
            "History for ID {:?}",
            ToastNotificationManager::History()
                .and_then(|h| h.GetHistoryWithId(&HSTRING::from(ID)))
                .map(|_| "available")
        );
        println!(
            "Notifier setting {:?}",
            notifier().and_then(|n| n.Setting()).map(|s| s.0)
        );
        println!(
            "History {:?}",
            ToastNotificationManager::History().map(|_| "available")
        );
        assert!(matches!(permission(), "granted" | "default"));
        let notifier = notifier()?;
        let history = ToastNotificationManager::History()?;
        let tag = HSTRING::from(format!("qa{}", std::process::id()));
        let group = HSTRING::from("local-check");
        let app = HSTRING::from(ID);
        let inspect = || -> Result<Vec<String>> {
            let entries = history.GetHistoryWithId(&app)?;
            let mut found = Vec::new();
            for i in 0..entries.Size()? {
                let item = entries.GetAt(i)?;
                if item.Tag()? == tag && item.Group()? == group {
                    found.push(item.Content()?.GetXml()?.to_string());
                }
            }
            Ok(found)
        };
        assert!(inspect()?.is_empty());
        let verify = || -> Result<bool> {
            for n in [25, 75] {
                let xml = XmlDocument::new()?;
                xml.LoadXml(&HSTRING::from(Kind::DownloadProgress.xml(
                    false,
                    false,
                    Some(n),
                )))?;
                let item = ToastNotification::CreateToastNotification(&xml)?;
                item.SetGroup(&group)?;
                item.SetTag(&tag)?;
                item.SetSuppressPopup(true)?;
                notifier.Show(&item)?;
                let mut ok = false;
                for _ in 0..20 {
                    std::thread::sleep(std::time::Duration::from_millis(100));
                    let entries = inspect()?;
                    if entries.len() == 1 && entries[0].contains(&format!("0.{n}")) {
                        ok = true;
                        break;
                    }
                }
                if !ok {
                    return Ok(false);
                }
                println!("Verified one silent entry at {n}%");
            }
            Ok(true)
        };
        let result = verify();
        println!("Result {:?}, status {}", result, permission());
        history.RemoveGroupedTagWithId(&tag, &group, &app)?;
        assert!(result?);
        for _ in 0..20 {
            if inspect()?.is_empty() {
                return Ok(());
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        panic!("Probe entry still present")
    }
    pub fn clear(slot: Option<&str>) -> Result<()> {
        let mut active = ACTIVE.lock().unwrap_or_else(|e| e.into_inner());
        active.retain(|key, (toast, token, valid)| {
            if slot.is_some_and(|s| s != *key) {
                return true;
            }
            valid.store(false, Ordering::Release);
            let _ = toast.RemoveActivated(*token);
            false
        });
        let history = ToastNotificationManager::History()?;
        let (group, id) = (HSTRING::from(GROUP), HSTRING::from(ID));
        if let Some(name) = slot {
            history.RemoveGroupedTagWithId(&HSTRING::from(name), &group, &id)
        } else {
            history.RemoveGroupWithId(&group, &id)
        }
    }
}

fn main_window(window: &tauri::WebviewWindow) -> bool {
    window.label() == "main"
        && window.url().is_ok_and(|url| {
            let origin = url.origin().ascii_serialization();
            origin == "http://tauri.localhost"
                || (cfg!(debug_assertions) && origin == "http://localhost:5173")
        })
}

#[tauri::command]
pub fn notification_permission(window: tauri::WebviewWindow) -> &'static str {
    #[cfg(windows)]
    if main_window(&window) {
        return platform::permission();
    }
    "unavailable"
}

#[tauri::command]
pub fn show_system_notification(
    window: tauri::WebviewWindow,
    kind: Kind,
    server: bool,
    percent: Option<u8>,
    discreet: bool,
    background: bool,
) -> Result<(), String> {
    if !main_window(&window)
        || window
            .state::<DesktopState>()
            .locked
            .load(Ordering::Acquire)
        || (background && window.is_focused().unwrap_or(true))
    {
        return Err("Notifications paused".into());
    }
    #[cfg(windows)]
    if matches!(platform::permission(), "granted" | "default") {
        return platform::show(window.app_handle().clone(), kind, server, percent, discreet)
            .map_err(|_| "Windows could not show the notification".into());
    }
    Err("System notifications unavailable".into())
}

#[tauri::command]
pub fn clear_system_notifications(window: tauri::WebviewWindow, slot: Option<String>) {
    if !main_window(&window)
        || !matches!(
            slot.as_deref(),
            None | Some("device" | "server" | "chapters" | "library" | "backup" | "sync" | "test")
        )
    {
        return;
    }
    clear(slot.as_deref());
}
pub fn clear(slot: Option<&str>) {
    #[cfg(windows)]
    let _ = platform::clear(slot);
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn progress_and_result_share_a_slot_and_fixed_route() {
        for server in [false, true] {
            let (slot, _, _) = Kind::DownloadProgress.content(server);
            assert_eq!(slot, Kind::DownloadDone.content(server).0);
            assert_eq!(slot, Kind::DownloadError.content(server).0);
            assert!(Kind::DownloadProgress
                .xml(server, false, Some(45))
                .contains("value=\"0.45\""));
            assert!(!Kind::DownloadProgress
                .xml(server, true, Some(45))
                .contains("progress"));
        }
        assert!(matches!(
            Kind::Backup.content(false).2,
            Destination::Notification("backupsettings")
        ));
        assert!(serde_json::from_str::<Kind>("\"https://example.org\"").is_err());
    }
}
