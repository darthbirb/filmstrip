//! The least the window goes to, and keeping it on its screen. DECISIONS.md "The smallest window".

use std::sync::{Mutex, PoisonError};

use tauri::{Manager, PhysicalPosition, PhysicalSize, WebviewWindow, WindowEvent};
use windows::Foundation::TypedEventHandler;
use windows::UI::ViewManagement::UISettings;
use windows::Win32::UI::WindowsAndMessaging::{
    GUI_INMOVESIZE, GUITHREADINFO, GetGUIThreadInfo, GetWindowThreadProcessId, IsZoomed,
};

use crate::config::Config;

/// The page at its least with the interface at 100%, in logical pixels, both ways.
const COMFORTABLE: f64 = 480.0;

type Size = PhysicalSize<u32>;

/// What of a screen the taskbar leaves, in physical pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Area {
    x: i32,
    y: i32,
    size: Size,
}

/// A screen and the window's own frame there, whose unseen border counts in the window's size.
#[derive(Debug, Clone, Copy)]
struct Screen {
    scale: f64,
    area: Area,
    frame: Size,
}

impl Screen {
    /// The page's least: what is comfortable for text this large, and never more than leaves the
    /// whole window half the screen, rounded down so that a snapped half is not refused.
    fn least(&self, text: f64) -> Size {
        let comfortable = (COMFORTABLE * text * self.scale).round() as u32;
        let half = |whole: u32, frame: u32| (whole / 2).saturating_sub(frame).max(1);
        Size::new(
            comfortable.min(half(self.area.size.width, self.frame.width)),
            comfortable.min(half(self.area.size.height, self.frame.height)),
        )
    }

    /// Where a window whose page is this large stands, moved only as far as keeps it on the screen.
    fn place(&self, at: PhysicalPosition<i32>, page: Size) -> PhysicalPosition<i32> {
        let along = |at: i32, size: u32, from: i32, room: u32| {
            let last = from + room as i32 - size as i32;
            if at > last { last.max(from) } else { at }
        };
        let Area { x, y, size } = self.area;
        PhysicalPosition::new(
            along(at.x, page.width + self.frame.width, x, size.width),
            along(at.y, page.height + self.frame.height, y, size.height),
        )
    }

    /// The largest page of this size or less that the screen holds.
    fn holds(&self, page: Size) -> Size {
        let Size { width, height } = self.area.size;
        Size::new(
            page.width.min(width.saturating_sub(self.frame.width)),
            page.height.min(height.saturating_sub(self.frame.height)),
        )
    }
}

/// What the window is to be told.
#[derive(Debug, Default, PartialEq, Eq)]
struct Change {
    least: Option<Size>,
    page: Option<Size>,
}

/// A window under its least is grown, but under a drag only as the least changes: a size set at
/// every step would fight the pointer.
fn change(told: Option<Size>, least: Size, page: Size, dragged: bool) -> Change {
    let new = told != Some(least);
    let grown = Size::new(page.width.max(least.width), page.height.max(least.height));
    Change {
        least: new.then_some(least),
        page: (grown != page && (new || !dragged)).then_some(grown),
    }
}

/// The interface size, Windows' text size, and the least the window was last told.
pub struct Least {
    interface: Mutex<f64>,
    told: Mutex<Option<Size>>,
    settings: Option<UISettings>,
}

fn held<T>(lock: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    lock.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Least {
    /// How large text is over the screen's own scale. Windows' text size scales the page as the
    /// interface size does.
    fn text(&self) -> f64 {
        let windows = self
            .settings
            .as_ref()
            .and_then(|on| on.TextScaleFactor().ok());
        *held(&self.interface) * windows.unwrap_or(1.0)
    }
}

/// Before the window shows: its least, a size its screen holds, and both kept as either changes.
pub fn open(window: &WebviewWindow, config: &Config) -> tauri::Result<()> {
    let settings = UISettings::new().ok();
    if let Some(settings) = &settings {
        let window = window.clone();
        let _ = settings.TextScaleFactorChanged(&TypedEventHandler::new(move |_, _| {
            settle_soon(&window);
            Ok(())
        }));
    }
    window.manage(Least {
        interface: Mutex::new(config.interface_size()),
        told: Mutex::new(None),
        settings,
    });
    settle(window)?;
    if let Some(screen) = screen(window)? {
        let page = window.inner_size()?;
        resize(window, &screen, screen.holds(page))?;
    }
    let watched = window.clone();
    window.on_window_event(move |event| {
        if may_change_the_least(event) {
            let _ = settle(&watched);
        }
    });
    Ok(())
}

/// A change of scale moves or resizes the window too, once it is over. A new resolution or a moved
/// taskbar sends nothing, so those are caught as the window is next activated.
fn may_change_the_least(event: &WindowEvent) -> bool {
    matches!(
        event,
        WindowEvent::Moved(_) | WindowEvent::Resized(_) | WindowEvent::Focused(true)
    )
}

/// The interface size as it is chosen.
pub fn set_interface_size(window: &WebviewWindow, size: f64) {
    if let Some(state) = window.try_state::<Least>() {
        *held(&state.interface) = size;
        settle_soon(window);
    }
}

fn settle_soon(window: &WebviewWindow) {
    let settled = window.clone();
    let _ = window.run_on_main_thread(move || {
        let _ = settle(&settled);
    });
}

/// Tells the window its least on the screen it is on, and grows it to that.
fn settle(window: &WebviewWindow) -> tauri::Result<()> {
    // Tauri takes a maximised window out of that to set its least, so it waits until restored.
    if window.is_minimized()? || window.is_fullscreen()? || zoomed(window)? {
        return Ok(());
    }
    let (Some(state), Some(screen)) = (window.try_state::<Least>(), screen(window)?) else {
        return Ok(());
    };
    let least = screen.least(state.text());
    let page = window.inner_size()?;
    // Setting either sends more events, which come back here, so what was told is kept first.
    let told = held(&state.told).replace(least);
    let change = change(told, least, page, dragged(window)?);
    if let Some(least) = change.least {
        window.set_min_size(Some(least))?;
    }
    if let Some(page) = change.page {
        resize(window, &screen, page)?;
    }
    Ok(())
}

fn resize(window: &WebviewWindow, screen: &Screen, page: Size) -> tauri::Result<()> {
    let at = window.outer_position()?;
    let place = screen.place(at, page);
    if place != at {
        window.set_position(place)?;
    }
    if page != window.inner_size()? {
        window.set_size(page)?;
    }
    Ok(())
}

/// The screen the window is on; none while it crosses to one of another scale.
fn screen(window: &WebviewWindow) -> tauri::Result<Option<Screen>> {
    let Some(monitor) = window.current_monitor()? else {
        return Ok(None);
    };
    if monitor.scale_factor() != window.scale_factor()? {
        return Ok(None);
    }
    let (outer, inner) = (window.outer_size()?, window.inner_size()?);
    let area = monitor.work_area();
    Ok(Some(Screen {
        scale: monitor.scale_factor(),
        area: Area {
            x: area.position.x,
            y: area.position.y,
            size: area.size,
        },
        frame: Size::new(
            outer.width.saturating_sub(inner.width),
            outer.height.saturating_sub(inner.height),
        ),
    }))
}

/// Asked of Windows, since Tauri hears of it only after the move that maximising makes.
fn zoomed(window: &WebviewWindow) -> tauri::Result<bool> {
    let hwnd = window.hwnd()?;
    // SAFETY: takes any handle, and answers no for one that is not a window.
    Ok(unsafe { IsZoomed(hwnd) }.as_bool())
}

/// Whether the pointer or the keyboard is moving or sizing it.
fn dragged(window: &WebviewWindow) -> tauri::Result<bool> {
    let hwnd = window.hwnd()?;
    let mut thread = GUITHREADINFO {
        cbSize: size_of::<GUITHREADINFO>() as u32,
        ..Default::default()
    };
    // SAFETY: `thread` outlives the call and says its own size.
    let read = unsafe { GetGUIThreadInfo(GetWindowThreadProcessId(hwnd, None), &mut thread) };
    Ok(read.is_ok() && thread.flags.contains(GUI_INMOVESIZE))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A 1920×1080 screen at this scale, its taskbar 48 logical pixels, and the frame Windows 11
    /// puts round an undecorated window there, rounded up.
    fn screen(scale: f64) -> Screen {
        let edge = (8.0 * scale).ceil() as u32;
        Screen {
            scale,
            area: Area {
                x: 0,
                y: 0,
                size: Size::new(1920, 1080 - (48.0 * scale) as u32),
            },
            frame: Size::new(2 * edge, edge + scale.round() as u32),
        }
    }

    const SCALES: [f64; 3] = [1.0, 1.25, 1.5];
    const SIZES: [f64; 5] = [0.8, 1.0, 1.25, 1.5, 2.0];

    #[test]
    fn with_room_the_least_is_what_is_comfortable_times_the_interface_size() {
        let mut large = screen(1.0);
        large.area.size = Size::new(3840, 2112);
        assert_eq!(
            SIZES.map(|size| large.least(size)),
            [384, 480, 600, 720, 960].map(|side| Size::new(side, side))
        );
        large.scale = 1.5;
        assert_eq!(large.least(1.0), Size::new(720, 720));
    }

    #[test]
    fn the_whole_window_always_fits_half_the_screen_each_way() {
        for scale in SCALES {
            for size in SIZES.into_iter().chain([4.5]) {
                let on = screen(scale);
                let least = on.least(size);
                assert!((least.width + on.frame.width) * 2 <= on.area.size.width);
                assert!((least.height + on.frame.height) * 2 <= on.area.size.height);
            }
        }
        let mut odd = screen(1.0);
        odd.area.size = Size::new(1367, 721);
        assert_eq!(odd.least(2.0), Size::new(683 - 16, 360 - 9));
    }

    /// The boxes the interface tests measure in. DEVELOPMENT.md "Sizes to check".
    #[test]
    fn the_smallest_pages_are_the_ones_the_interface_is_checked_at() {
        let logical = |scale: f64, text: f64| {
            let least = screen(scale).least(text);
            [least.width, least.height].map(|side| (f64::from(side) / scale) as u32)
        };
        assert_eq!(
            SCALES.map(|scale| logical(scale, 1.0)),
            [[480, 480], [480, 399], [480, 326]]
        );
        assert_eq!(
            SCALES.map(|scale| logical(scale, 2.0)),
            [[944, 507], [752, 399], [624, 326]]
        );
    }

    #[test]
    fn a_screen_too_small_to_halve_still_leaves_a_window() {
        let mut tiny = screen(1.0);
        tiny.area.size = Size::new(20, 10);
        assert_eq!(tiny.least(1.0), Size::new(1, 1));
    }

    #[test]
    fn a_window_grows_to_a_new_least_and_never_shrinks_to_one() {
        let least = Size::new(600, 500);
        let small = change(None, least, Size::new(480, 700), false);
        assert_eq!(small.least, Some(least));
        assert_eq!(small.page, Some(Size::new(600, 700)));
        let large = change(Some(Size::new(960, 507)), least, Size::new(960, 700), false);
        assert_eq!(large.least, Some(least));
        assert_eq!(large.page, None);
    }

    #[test]
    fn coming_back_to_the_window_catches_what_a_new_resolution_did_not_send() {
        assert!(may_change_the_least(&WindowEvent::Focused(true)));
        assert!(!may_change_the_least(&WindowEvent::Focused(false)));

        let small = screen(1.5);
        let mut large = small;
        large.area.size = Size::new(2560, 1440 - 72);
        let (low, high) = (small.least(1.0), large.least(1.0));
        assert_eq!(
            change(Some(high), low, high, false),
            Change {
                least: Some(low),
                page: None
            }
        );
        assert_eq!(
            change(Some(low), high, low, false),
            Change {
                least: Some(high),
                page: Some(high)
            }
        );
        assert_eq!(change(Some(low), low, low, false), Change::default());
    }

    #[test]
    fn settling_ends_whatever_the_window_makes_of_it() {
        let least = Size::new(600, 500);
        for refuses in [false, true] {
            for dragged in [false, true] {
                let (mut told, mut page) = (None, Size::new(400, 400));
                let mut sized = 0;
                // Windows sends an event only for a size that is not the one it had.
                loop {
                    let now = change(told, least, page, dragged);
                    told = Some(least);
                    let next = now.page.filter(|_| !refuses).unwrap_or(page);
                    if next == page {
                        break;
                    }
                    page = next;
                    sized += 1;
                    assert!(sized < 3);
                }
                assert_eq!(page == least, !refuses);
                assert_eq!(change(told, least, page, true), Change::default());
            }
        }
    }

    #[test]
    fn one_restored_or_snapped_under_a_known_least_grows_but_not_under_a_drag() {
        let least = Size::new(600, 500);
        let small = Size::new(400, 500);
        assert_eq!(change(Some(least), least, small, false).page, Some(least));
        assert_eq!(change(Some(least), least, small, true), Change::default());
    }

    #[test]
    fn a_window_that_grows_past_an_edge_moves_back_on_to_its_screen() {
        let mut second = screen(1.0);
        second.area.x = 1920;
        second.area.y = 40;
        let page = Size::new(944, 507);
        let place = |x, y| second.place(PhysicalPosition::new(x, y), page);
        assert_eq!(place(2000, 100), PhysicalPosition::new(2000, 100));
        assert_eq!(
            place(3500, 900),
            PhysicalPosition::new(3840 - 960, 40 + 1032 - 516)
        );
        assert_eq!(place(1912, 32), PhysicalPosition::new(1912, 32));
    }

    #[test]
    fn a_window_opens_no_larger_than_its_screen() {
        let small = screen(1.5);
        let page = small.holds(Size::new(1920, 1230));
        assert_eq!(page, Size::new(1920 - 24, 1008 - 14));
        assert_eq!(
            small.place(PhysicalPosition::new(78, 78), page),
            PhysicalPosition::new(0, 0)
        );
        assert_eq!(small.holds(Size::new(720, 720)), Size::new(720, 720));
    }
}
