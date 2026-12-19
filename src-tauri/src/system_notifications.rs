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

#[derive(Default, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Extra {
    token: Option<uuid::Uuid>,
    action: Option<String>,
    count: Option<u32>,
    books: Option<u32>,
    done: Option<u32>,
    total: Option<u32>,
    art: Option<Vec<u8>>,
}

impl Kind {
    fn action(
        self,
        server: bool,
        discreet: bool,
        extra: &Extra,
    ) -> Option<(&'static str, &'static str)> {
        if discreet || server || extra.token.is_none() {
            return None;
        }
        match (self, extra.action.as_deref()) {
            (Self::Chapters, Some("seen")) => Some(("seen", "Mark as seen")),
            (Self::DownloadProgress, Some("pause")) => Some(("pause", "Pause")),
            (Self::DownloadDone, Some("read")) => Some(("read", "Read now")),
            _ => None,
        }
    }
    fn target(
        self,
        server: bool,
        discreet: bool,
        extra: &Extra,
        args: &str,
    ) -> Option<Destination> {
        if args.is_empty() || args == "view" {
            return Some(self.content(server).2);
        }
        let (action, _) = self.action(server, discreet, extra)?;
        if args != action {
            return None;
        }
        Some(Destination::AlertAction {
            token: extra.token?.to_string(),
            action,
        })
    }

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
    #[cfg(test)]
    fn xml(self, server: bool, discreet: bool, percent: Option<u8>) -> String {
        self.rich_xml(server, discreet, percent, &Extra::default(), None)
    }
    fn rich_xml(
        self,
        server: bool,
        discreet: bool,
        percent: Option<u8>,
        extra: &Extra,
        cover: Option<&str>,
    ) -> String {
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
        let view = match self {
            Self::Chapters | Self::LibraryProgress | Self::LibraryDone | Self::LibraryError => {
                "View updates"
            }
            Self::Backup => "Review backups",
            Self::Sync => "Review sync",
            Self::Test => "Open settings",
            _ => "View downloads",
        };
        let view = if discreet { "Open Yomikura" } else { view };
        let secondary = self
            .action(server, discreet, extra)
            .map(|(id, label)| {
                format!(
                    r#"<action content="{label}" arguments="{id}" activationType="foreground"/>"#
                )
            })
            .unwrap_or_default();
        let mut detail = body.to_string();
        let mut artwork = String::new();
        if !discreet {
            if let (Self::Chapters, Some(count), Some(books)) = (self, extra.count, extra.books) {
                if books > 0 && books <= count && count <= 100 {
                    detail = if count == 1 {
                        String::from("1 new chapter in your library.")
                    } else {
                        format!(
                            "{}{} new {} across {} {}.",
                            count,
                            if count == 100 { "+" } else { "" },
                            if count == 1 { "chapter" } else { "chapters" },
                            books,
                            if books == 1 { "book" } else { "books" }
                        )
                    };
                }
            }
            if let (true, Some(done), Some(total)) = (progress, extra.done, extra.total) {
                if total > 0 && done <= total {
                    detail = format!(
                        "{body} · {done} of {total} {}",
                        if matches!(self, Self::LibraryProgress) {
                            "titles"
                        } else {
                            "pages"
                        }
                    );
                }
            }
            if let Some(url) = cover {
                let safe = url
                    .replace('&', "&amp;")
                    .replace('"', "&quot;")
                    .replace('<', "&lt;")
                    .replace('>', "&gt;");
                artwork = format!(r#"<image placement="appLogoOverride" src="{safe}"/>"#);
            }
        }
        format!(
            r#"<toast><visual><binding template="ToastGeneric"><text>Yomikura</text><text>{detail}</text>{artwork}{bar}</binding></visual>{audio}<actions>{secondary}<action content="{view}" arguments="view" activationType="foreground"/></actions></toast>"#
        )
    }
}

#[cfg(windows)]
mod platform {
    use super::*;
    use std::sync::{atomic::AtomicBool, Arc};
    use windows::{
        core::{IInspectable, Interface, Result, HSTRING},
        Data::Xml::Dom::XmlDocument,
        Foundation::TypedEventHandler,
        UI::Notifications::{
            NotificationSetting, ToastActivatedEventArgs, ToastNotification,
            ToastNotificationManager, ToastNotifier,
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
    // Encode only fixed-size pixels. No caller-supplied filename, URI or encoded image.
    fn cover_file(pixels: &[u8]) -> Option<(std::fs::File, String)> {
        if pixels.len() != 64 * 96 * 4 {
            return None;
        }
        use std::os::windows::fs::OpenOptionsExt;
        // Windows removes the thumbnail after the last handle closes, even on a crash.
        const FILE_FLAG_DELETE_ON_CLOSE: u32 = 0x04000000;
        let path =
            std::env::temp_dir().join(format!("yomikura-cover-{}.png", uuid::Uuid::new_v4()));
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .custom_flags(FILE_FLAG_DELETE_ON_CLOSE)
            .open(&path)
            .ok()?;
        {
            let mut encoder = png::Encoder::new(&mut file, 64, 96);
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            let mut writer = encoder.write_header().ok()?;
            writer.write_image_data(pixels).ok()?;
            writer.finish().ok()?;
        }
        let url = tauri::Url::from_file_path(path).ok()?.to_string();
        Some((file, url))
    }
    #[test]
    fn temporary_art_is_bounded_and_removed() {
        assert!(cover_file(&[0; 64]).is_none());
        let (file, url) = cover_file(&vec![100; 64 * 96 * 4]).unwrap();
        let path = tauri::Url::parse(&url).unwrap().to_file_path().unwrap();
        assert!(std::fs::read(&path).unwrap().starts_with(b"\x89PNG"));
        drop(file);
        assert!(!path.exists());
    }
    type Entry = (
        ToastNotification,
        i64,
        Arc<AtomicBool>,
        Option<(std::fs::File, String)>,
    );
    // Hold the event source until the notification is replaced or cleared.
    // Only the seven fixed tags below can ever occupy a slot.
    static ACTIVE: std::sync::LazyLock<
        std::sync::Mutex<std::collections::HashMap<&'static str, Entry>>,
    > = std::sync::LazyLock::new(Default::default);
    pub fn show(
        app: tauri::AppHandle,
        kind: Kind,
        server: bool,
        percent: Option<u8>,
        discreet: bool,
        mut extra: Extra,
    ) -> Result<()> {
        let (slot, _, _) = kind.content(server);
        let pixels = extra.art.take();
        let cover = if !discreet && !server && matches!(kind, Kind::DownloadDone | Kind::Chapters) {
            pixels.as_deref().and_then(cover_file)
        } else {
            None
        };
        let xml = XmlDocument::new()?;
        xml.LoadXml(&HSTRING::from(kind.rich_xml(
            server,
            discreet,
            percent,
            &extra,
            cover.as_ref().map(|(_, url)| url.as_str()),
        )))?;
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
            move |_, args| {
                let arguments = args
                    .as_ref()
                    .and_then(|a| a.cast::<ToastActivatedEventArgs>().ok())
                    .and_then(|event| event.Arguments().ok())
                    .map(|s| s.to_string())
                    .unwrap_or_default();
                let Some(route) = kind.target(server, discreet, &extra, &arguments) else {
                    return Ok(());
                };
                let handle = app.clone();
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
        if let Some((prev, id, previous, _old_cover)) =
            active.insert(slot, (toast, token, live, cover))
        {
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
                let extra = Extra {
                    token: Some(uuid::Uuid::new_v4()),
                    action: Some("pause".into()),
                    done: Some(n as u32),
                    total: Some(100),
                    ..Default::default()
                };
                xml.LoadXml(&HSTRING::from(Kind::DownloadProgress.rich_xml(
                    false,
                    false,
                    Some(n),
                    &extra,
                    None,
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
                    if entries.len() == 1
                        && entries[0].contains(&format!("0.{n}"))
                        && entries[0].contains("Pause")
                        && entries[0].contains("View downloads")
                    {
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
        active.retain(|key, (toast, token, valid, _cover)| {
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
    extra: Option<Extra>,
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
        return platform::show(
            window.app_handle().clone(),
            kind,
            server,
            percent,
            discreet,
            extra.unwrap_or_default(),
        )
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
    fn action_contract() {
        let extra = Extra {
            token: Some(uuid::Uuid::new_v4()),
            action: Some("pause".into()),
            done: Some(6),
            total: Some(8),
            ..Default::default()
        };
        let kind = Kind::DownloadProgress;
        let msg = kind.rich_xml(false, false, Some(75), &extra, None);
        assert!(
            msg.contains("Pause") && msg.contains("6 of 8 pages") && msg.contains("View downloads")
        );
        assert!(matches!(
            kind.target(false, false, &extra, "pause"),
            Some(Destination::AlertAction {
                action: "pause",
                ..
            })
        ));
        assert!(kind.target(false, false, &extra, "read").is_none());
        assert!(kind.target(true, false, &extra, "pause").is_none());
        assert!(kind.target(false, true, &extra, "pause").is_none());
        let private = kind.rich_xml(false, true, Some(75), &extra, Some("file:///private"));
        for text in ["Pause", "6 of 8", "file:///", "View downloads", "progress"] {
            assert!(!private.contains(text))
        }
    }
    #[test]
    fn reading_actions_belong_to_their_offer_and_do_not_leak_into_private_alerts() {
        for (kind, action, label, destination) in [
            (Kind::Chapters, "seen", "Mark as seen", "updates"),
            (Kind::DownloadDone, "read", "Read now", "downloads"),
        ] {
            let id = uuid::Uuid::new_v4();
            let extra = Extra {
                token: Some(id),
                action: Some(action.into()),
                count: Some(12),
                books: Some(5),
                ..Default::default()
            };
            let cover = Some("file:///local/cover&art.png");
            let xml = kind.rich_xml(false, false, None, &extra, cover);
            assert!(xml.contains(&format!(r#"content="{label}" arguments="{action}""#)));
            assert!(xml.contains("file:///local/cover&amp;art.png"));
            assert!(!xml.contains(&id.to_string()));
            if action == "seen" {
                assert!(xml.contains("12 new chapters across 5 books."));
            }
            let target = kind.target(false, false, &extra, action).unwrap();
            assert_eq!(
                serde_json::to_value(target).unwrap(),
                serde_json::json!({"alertaction":{"action":action,"token":id.to_string()}})
            );
            for args in ["", "view"] {
                assert!(matches!(
                    kind.target(false, false, &extra, args),
                    Some(Destination::Notification(route)) if route == destination
                ));
            }
            for other in ["pause", "read", "seen", "https://example.invalid/"] {
                if other != action {
                    assert!(kind.target(false, false, &extra, other).is_none());
                }
            }
            let private = kind.rich_xml(false, true, None, &extra, cover);
            assert!(private.contains("Open Yomikura"));
            for detail in [label, "file:///", "12 new chapters", "5 books"] {
                assert!(!private.contains(detail));
            }
            assert!(kind.target(false, true, &extra, action).is_none());
            assert!(kind.target(true, false, &extra, action).is_none());
            assert!(kind
                .target(false, false, &Extra::default(), action)
                .is_none());
        }
    }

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
