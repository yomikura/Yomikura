/// Return a client size only when the restored window would exceed the monitor's
/// usable area. Account for both display scaling and native window decorations.
fn bounded_client_size(
    inner: (u32, u32),
    outer: (u32, u32),
    work: (u32, u32),
    scale: f64,
) -> Option<(u32, u32)> {
    if work.0 == 0 || work.1 == 0 || outer.0 <= work.0 && outer.1 <= work.1 {
        return None;
    }
    let margin = window_margin(scale);
    let decoration = (
        outer.0.saturating_sub(inner.0),
        outer.1.saturating_sub(inner.1),
    );
    Some((
        inner
            .0
            .min(work.0.saturating_sub(decoration.0 + margin).max(1)),
        inner
            .1
            .min(work.1.saturating_sub(decoration.1 + margin).max(1)),
    ))
}

// The library rail fits at 1024 logical pixels. On a smaller work area,
// preserve the same taskbar and frame clearance used at startup.
fn tablet_floor(work: (u32, u32), frame: (u32, u32), scale: f64) -> (u32, u32) {
    let tablet = (
        (1024.0 * scale).round() as u32,
        (768.0 * scale).round() as u32,
    );
    let margin = window_margin(scale);
    (
        tablet.0.min(work.0.saturating_sub(frame.0 + margin).max(1)),
        tablet.1.min(work.1.saturating_sub(frame.1 + margin).max(1)),
    )
}

fn window_margin(scale: f64) -> u32 {
    (16.0 * scale.clamp(1.0, 4.0)).round() as u32 * 2
}

fn apply_tablet_floor(
    window: &tauri::WebviewWindow,
    previous: &std::sync::Mutex<Option<(u32, u32, f64)>>,
) -> tauri::Result<()> {
    let Some(monitor) = window.current_monitor()? else {
        return Ok(());
    };
    let size = monitor.work_area().size;
    let scale = monitor.scale_factor();
    let display = (size.width, size.height, scale);
    // Windows can send a nested move or resize when constraints change.
    let Ok(mut last) = previous.try_lock() else {
        return Ok(());
    };
    if *last == Some(display)
        || size.width == 0
        || size.height == 0
        || window.is_minimized()?
        || window.is_maximized()?
        || window.is_fullscreen()?
    {
        return Ok(());
    }
    let outer = window.outer_size()?;
    let inner = window.inner_size()?;
    let frame = (
        outer.width.saturating_sub(inner.width),
        outer.height.saturating_sub(inner.height),
    );
    let (width, height) = tablet_floor((size.width, size.height), frame, scale);
    window.set_min_size(Some(tauri::PhysicalSize::new(width, height)))?;
    // The tracking minimum constrains dragging, but Windows can restore an
    // older, smaller client size without applying that constraint.
    if inner.width < width || inner.height < height {
        window.set_size(tauri::PhysicalSize::new(
            inner.width.max(width),
            inner.height.max(height),
        ))?;
    }
    *last = Some(display);
    Ok(())
}

pub fn install_resize_floor(window: &tauri::WebviewWindow) {
    use tauri::{Manager, WindowEvent};
    let previous = std::sync::Mutex::new(None);
    let app = window.app_handle().clone();
    let label = window.label().to_owned();
    if let Err(error) = apply_tablet_floor(window, &previous) {
        eprintln!("Could not set the initial window minimum: {error}");
    }
    window.on_window_event(move |event| {
        if matches!(
            event,
            WindowEvent::Moved(_)
                | WindowEvent::ScaleFactorChanged { .. }
                | WindowEvent::Resized(_)
        ) {
            if let Some(current) = app.get_webview_window(&label) {
                if let Err(error) = apply_tablet_floor(&current, &previous) {
                    eprintln!("Could not update the window minimum: {error}");
                }
            }
        }
    });
}

fn bounded_axis(position: i32, length: u32, work_start: i32, work_length: u32) -> i32 {
    let latest_start = (i64::from(work_start) + i64::from(work_length.saturating_sub(length)))
        .min(i64::from(i32::MAX)) as i32;
    position.clamp(work_start, latest_start)
}

pub fn fit_initial_window(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    if window.is_maximized()? || window.is_fullscreen()? {
        return Ok(());
    }
    let Some(monitor) = window.current_monitor()?.or(window.primary_monitor()?) else {
        return Ok(());
    };
    let inner = window.inner_size()?;
    let outer = window.outer_size()?;
    let work = monitor.work_area();
    if work.size.width == 0 || work.size.height == 0 {
        return Ok(());
    }
    if let Some((width, height)) = bounded_client_size(
        (inner.width, inner.height),
        (outer.width, outer.height),
        (work.size.width, work.size.height),
        monitor.scale_factor(),
    ) {
        window.set_size(tauri::PhysicalSize::new(width, height))?;
        let decorated_width = width + outer.width.saturating_sub(inner.width);
        let decorated_height = height + outer.height.saturating_sub(inner.height);
        window.set_position(tauri::PhysicalPosition::new(
            work.position.x + (work.size.width.saturating_sub(decorated_width) / 2) as i32,
            work.position.y + (work.size.height.saturating_sub(decorated_height) / 2) as i32,
        ))?;
    } else {
        let position = window.outer_position()?;
        let x = bounded_axis(position.x, outer.width, work.position.x, work.size.width);
        let y = bounded_axis(position.y, outer.height, work.position.y, work.size.height);
        if x != position.x || y != position.y {
            window.set_position(tauri::PhysicalPosition::new(x, y))?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{bounded_axis, bounded_client_size, tablet_floor};

    #[test]
    fn tablet_minimum_is_scaled_once_and_keeps_a_large_display_resizable() {
        assert_eq!(tablet_floor((1920, 1040), (16, 39), 1.0), (1024, 768));
        assert_eq!(tablet_floor((3840, 2080), (32, 78), 2.0), (2048, 1536));
        assert_eq!(tablet_floor((2560, 1400), (20, 49), 1.25), (1280, 960));
    }

    #[test]
    fn tablet_minimum_cannot_override_the_work_area_or_startup_fit() {
        assert_eq!(tablet_floor((1280, 752), (16, 39), 1.0), (1024, 681));
        assert_eq!(tablet_floor((1200, 1800), (24, 58), 1.5), (1128, 1152));
        assert_eq!(tablet_floor((1366, 728), (24, 58), 1.5), (1294, 622));
        assert_eq!(tablet_floor((10, 10), (16, 39), 1.0), (1, 1));
    }

    #[test]
    fn smaller_displays_keep_the_whole_decorated_window_above_the_taskbar() {
        let size = bounded_client_size((1280, 900), (1296, 939), (1280, 752), 1.0).unwrap();
        assert!(size.0 + 16 + 32 <= 1280);
        assert!(size.1 + 39 + 32 <= 752);
    }
    #[test]
    fn high_dpi_uses_physical_work_area_and_scaled_margins() {
        let size = bounded_client_size((1920, 1350), (1944, 1408), (1920, 1128), 1.5).unwrap();
        assert!(size.0 + 24 + 48 <= 1920);
        assert!(size.1 + 58 + 48 <= 1128);
    }
    #[test]
    fn one_twenty_five_scale_leaves_a_margin_on_a_short_display() {
        let size = bounded_client_size((1600, 1000), (1620, 1049), (1536, 824), 1.25).unwrap();
        assert_eq!(size, (1476, 735));
    }
    #[test]
    fn a_fitting_window_moves_back_into_the_work_area_without_resizing() {
        assert_eq!(bounded_axis(1200, 816, 0, 1280), 464);
        assert_eq!(bounded_axis(760, 626, 0, 752), 126);
        assert_eq!(bounded_axis(-2000, 816, -1920, 1920), -1920);
        assert_eq!(bounded_axis(-1600, 816, -1920, 1920), -1600);
    }
    #[test]
    fn a_fitting_saved_window_keeps_its_size() {
        assert_eq!(
            bounded_client_size((800, 600), (816, 639), (1280, 752), 1.0),
            None
        );
    }
    #[test]
    fn unavailable_monitor_dimensions_do_not_resize_the_window() {
        assert_eq!(
            bounded_client_size((800, 600), (816, 639), (0, 0), 1.0),
            None
        );
    }
}
