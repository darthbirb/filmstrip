//! `filmstrip.config.json`: only what has no home in the database — window
//! placement, interface preferences, and how many backups of the database are kept.
//! DECISIONS.md "Nothing outside the app folder".

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::error::{AppError, Result};
use crate::theme::Theme;

const CONFIG_NAME: &str = "filmstrip.config.json";

/// The app-owned directory beside the executable: the database, the cache, the
/// trash, WebView2's profile.
pub const APP_DATA_DIR: &str = "data";

/// Directory of the running executable — `src-tauri/target/debug` in development.
pub fn app_dir() -> Result<PathBuf> {
    let exe = std::env::current_exe()?;
    exe.parent()
        .map(PathBuf::from)
        .ok_or_else(|| AppError::invalid("the executable has no parent directory"))
}

pub fn app_data_dir() -> Result<PathBuf> {
    Ok(app_dir()?.join(APP_DATA_DIR))
}

pub fn config_path() -> Result<PathBuf> {
    Ok(app_dir()?.join(CONFIG_NAME))
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Config {
    pub window: Option<WindowState>,
    /// Whatever the interface keeps between sessions. Opaque on purpose: its
    /// shape belongs to the frontend, and Rust reads only `theme` inside it.
    pub ui: Option<serde_json::Value>,
    /// How many of the index's backups are kept. Here rather than in the index, which a restore
    /// replaces.
    pub backups_kept: Option<u32>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowState {
    pub width: u32,
    pub height: u32,
    pub x: i32,
    pub y: i32,
    pub maximized: bool,
}

impl Config {
    pub fn load() -> Config {
        config_path()
            .map(|path| Config::load_from(&path))
            .unwrap_or_default()
    }

    /// A missing or unreadable file is not an error: it means the defaults.
    pub fn load_from(path: &Path) -> Config {
        std::fs::read_to_string(path)
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default()
    }

    pub fn save(&self) -> Result<()> {
        self.save_to(&config_path()?)
    }

    pub fn save_to(&self, path: &Path) -> Result<()> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        std::fs::write(path, serde_json::to_string_pretty(self)?)?;
        Ok(())
    }

    pub fn set_window(state: WindowState) -> Result<()> {
        let mut config = Config::load();
        config.window = Some(state);
        config.save()
    }

    pub fn set_ui(preferences: serde_json::Value) -> Result<()> {
        let mut config = Config::load();
        config.ui = Some(preferences);
        config.save()
    }

    /// The theme the window opens in: Dark until another is chosen.
    pub fn theme(&self) -> Theme {
        self.ui
            .as_ref()
            .and_then(|ui| ui.get("theme"))
            .and_then(|theme| Theme::deserialize(theme).ok())
            .unwrap_or_default()
    }

    /// The interface size, 1 being 100%, held to what Settings offers.
    pub fn interface_size(&self) -> f64 {
        self.ui
            .as_ref()
            .and_then(|ui| ui.get("scale"))
            .and_then(serde_json::Value::as_f64)
            .map_or(1.0, |scale| scale.clamp(0.8, 2.0))
    }

    /// The number of backups kept: one of the four Settings offers, seven until another is chosen.
    pub fn backups_kept(&self) -> u32 {
        self.backups_kept
            .filter(|kept| BACKUPS_KEPT.contains(kept))
            .unwrap_or(BACKUPS_KEPT_FIRST)
    }

    pub fn set_backups_kept(kept: u32) -> Result<()> {
        if !BACKUPS_KEPT.contains(&kept) {
            return Err(AppError::invalid(format!(
                "{kept} is not a number of backups to keep"
            )));
        }
        let mut config = Config::load();
        config.backups_kept = Some(kept);
        config.save()
    }
}

/// The answers Backups to Keep offers.
pub const BACKUPS_KEPT: [u32; 4] = [3, 7, 14, 30];
pub const BACKUPS_KEPT_FIRST: u32 = 7;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::scratch;

    #[test]
    fn the_interface_preferences_survive_a_round_trip_untouched() {
        let path = scratch("config", "round-trip").join("filmstrip.config.json");
        let ui = serde_json::json!({ "scale": 1.25, "widths": { "nav": 18, "pane": 22 } });
        let config = Config {
            window: None,
            ui: Some(ui.clone()),
            backups_kept: None,
        };
        config.save_to(&path).unwrap();
        assert_eq!(Config::load_from(&path).ui, Some(ui));
    }

    #[test]
    fn backups_kept_are_seven_until_one_of_the_four_answers_is_chosen() {
        let path = scratch("config", "kept").join("filmstrip.config.json");
        assert_eq!(Config::load_from(&path).backups_kept(), 7);
        std::fs::write(&path, r#"{ "backupsKept": 14 }"#).unwrap();
        assert_eq!(Config::load_from(&path).backups_kept(), 14);
        std::fs::write(&path, r#"{ "backupsKept": 5 }"#).unwrap();
        assert_eq!(
            Config::load_from(&path).backups_kept(),
            7,
            "not an answer offered"
        );
    }

    #[test]
    fn the_interface_size_is_whole_until_chosen_and_never_past_what_is_offered() {
        let path = scratch("config", "interface-size").join("filmstrip.config.json");
        assert_eq!(Config::load_from(&path).interface_size(), 1.0);
        for (saved, size) in [
            (r#"{ "theme": "dark" }"#, 1.0),
            (r#"{ "scale": 1.5 }"#, 1.5),
            (r#"{ "scale": 2 }"#, 2.0),
            (r#"{ "scale": 40 }"#, 2.0),
            (r#"{ "scale": 0 }"#, 0.8),
            (r#"{ "scale": "large" }"#, 1.0),
        ] {
            std::fs::write(&path, format!(r#"{{ "ui": {saved} }}"#)).unwrap();
            assert_eq!(Config::load_from(&path).interface_size(), size);
        }
    }

    #[test]
    fn the_theme_is_dark_until_one_of_the_four_is_chosen() {
        let path = scratch("config", "theme").join("filmstrip.config.json");
        assert_eq!(Config::load_from(&path).theme(), Theme::Dark);
        for (saved, theme) in [
            (r#"{ "scale": 1.25 }"#, Theme::Dark),
            (r#"{ "theme": "system" }"#, Theme::System),
            (r#"{ "theme": "dark" }"#, Theme::Dark),
            (r#"{ "theme": "light" }"#, Theme::Light),
            (r#"{ "theme": "black" }"#, Theme::Black),
            (r#"{ "theme": "sepia" }"#, Theme::Dark),
            (r#"{ "theme": 3 }"#, Theme::Dark),
        ] {
            std::fs::write(&path, format!(r#"{{ "ui": {saved} }}"#)).unwrap();
            assert_eq!(Config::load_from(&path).theme(), theme, "{saved}");
        }
    }

    #[test]
    fn a_missing_or_broken_file_means_the_defaults() {
        let dir = scratch("config", "broken");
        assert!(Config::load_from(&dir.join("absent.json")).ui.is_none());
        std::fs::write(dir.join("broken.json"), "{ not json").unwrap();
        assert!(Config::load_from(&dir.join("broken.json")).ui.is_none());
    }
}
