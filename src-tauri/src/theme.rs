//! The theme chosen in Settings, and what it means for the window around the page.
//! DECISIONS.md "The look".

use serde::{Deserialize, Serialize};
use tauri::WebviewWindow;
use tauri::window::Color;
use ts_rs::TS;

/// System follows Windows, its dark meaning Dark; Black is only ever chosen.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum Theme {
    System,
    #[default]
    Dark,
    Light,
    Black,
}

const FIRST_PAINT: &str = include_str!("../../src/ipc/first-theme.js");

impl Theme {
    /// What the window's frame is told, and through it the page's `prefers-color-scheme`. None
    /// leaves both following Windows.
    pub fn frame(self) -> Option<tauri::Theme> {
        match self {
            Theme::System => None,
            Theme::Light => Some(tauri::Theme::Light),
            Theme::Dark | Theme::Black => Some(tauri::Theme::Dark),
        }
    }

    /// `--color-ground` of the theme in force, which System takes from `windows`.
    pub fn ground(self, windows: tauri::Theme) -> Color {
        match (self, windows) {
            (Theme::Light, _) | (Theme::System, tauri::Theme::Light) => {
                Color(0xe6, 0xe6, 0xe6, 255)
            }
            (Theme::Black, _) => Color(0x1c, 0x1c, 0x1c, 255),
            _ => Color(0x1f, 0x1f, 0x1f, 255),
        }
    }

    /// Puts the theme on the page before anything of it is drawn.
    pub fn first_paint(self) -> String {
        let name = serde_json::to_string(&self).unwrap_or_default();
        FIRST_PAINT.replace("\"CHOSEN\"", &name)
    }
}

/// The window's frame, and the colour behind the page, as the theme has them.
pub fn dress(window: &WebviewWindow, theme: Theme) -> tauri::Result<()> {
    window.set_theme(theme.frame())?;
    window.set_background_color(Some(theme.ground(window.theme()?)))
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL: [Theme; 4] = [Theme::System, Theme::Dark, Theme::Light, Theme::Black];

    #[test]
    fn the_frame_follows_the_theme_and_system_leaves_it_to_windows() {
        assert_eq!(
            ALL.map(Theme::frame),
            [
                None,
                Some(tauri::Theme::Dark),
                Some(tauri::Theme::Light),
                Some(tauri::Theme::Dark)
            ]
        );
    }

    /// A ground as the fixture has it, which `src/app/theme.test.tsx` holds `app.css` to.
    fn drawn(theme: &str) -> Color {
        let grounds: serde_json::Value =
            serde_json::from_str(include_str!("../../tests/fixtures/theme-grounds.json")).unwrap();
        let hex = grounds[theme].as_str().unwrap();
        let part = |at: usize| u8::from_str_radix(&hex[at..at + 2], 16).unwrap();
        Color(part(1), part(3), part(5), 255)
    }

    #[test]
    fn the_window_s_colour_is_the_page_s_ground_in_each_theme() {
        use tauri::Theme::{Dark, Light};
        let dark = drawn("dark");
        let light = drawn("light");
        let black = drawn("black");
        for windows in [Dark, Light] {
            assert_eq!(Theme::Dark.ground(windows), dark);
            assert_eq!(Theme::Light.ground(windows), light);
            assert_eq!(Theme::Black.ground(windows), black);
        }
        assert_eq!(Theme::System.ground(Dark), dark);
        assert_eq!(Theme::System.ground(Light), light);
    }

    #[test]
    fn the_first_paint_is_told_the_choice() {
        for (theme, name) in ALL.into_iter().zip(["system", "dark", "light", "black"]) {
            let script = theme.first_paint();
            assert!(script.contains(&format!("const chosen = \"{name}\";")));
        }
    }
}
