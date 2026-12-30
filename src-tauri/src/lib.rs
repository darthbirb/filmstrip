//! The desktop shell: one window, drawn without native chrome.

pub mod commands;
pub mod config;
pub mod db;
pub mod error;
pub mod fs;
pub mod jobs;
pub mod launch;
pub mod media;
pub mod query;
#[cfg(test)]
mod testing;
pub mod theme;
pub mod window;

use tauri::{Emitter, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};

/// Tauri's defaults, which `additional_browser_args` replaces rather than extends.
const WEBVIEW_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection";

/// Where Playwright attaches to the real window. DEVELOPMENT.md "Seeing the app".
#[cfg(debug_assertions)]
const DEBUG_PORT: u16 = 9322;

pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            if let Err(failure) = start(app) {
                launch::refuse(app.handle(), &failure);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::sources::list_sources,
            commands::sources::add_source,
            commands::sources::pick_folder,
            commands::sources::rename_source,
            commands::sources::set_source_kind,
            commands::sources::reveal_source,
            commands::folders::reveal_folder,
            commands::folders::reveal_held,
            commands::jobs::read_folder_again,
            commands::folders::create_folder,
            commands::folders::fill_new_folder,
            commands::folders::rename_folder,
            commands::folders::move_folder,
            commands::items::move_items,
            commands::items::rename_item,
            commands::trash::trash_items,
            commands::trash::binless_items,
            commands::trash::delete_for_good,
            commands::trash::look_in_bin,
            commands::trash::trash_to_empty,
            commands::trash::empty_trash,
            commands::folders::folder_file_count,
            commands::folders::folder_to_delete,
            commands::folders::delete_folder,
            commands::undo::undo_last,
            commands::undo::undo_batch,
            commands::undo::can_undo,
            commands::undo::act_to_undo,
            commands::undo::redo_last,
            commands::undo::redo_batch,
            commands::undo::act_to_redo,
            commands::undo::can_redo,
            commands::copy::clipboard_files,
            commands::copy::count_carried,
            commands::copy::paste_files,
            commands::copy::drop_files,
            commands::copy::cancel_copy,
            commands::items::cancel_move,
            commands::trash::cancel_delete,
            commands::export::export_plan,
            commands::export::pick_export_zip,
            commands::export::start_export,
            commands::export::cancel_export,
            commands::copy::reveal_path,
            commands::sources::remove_source,
            commands::browse::folder_children,
            commands::browse::list_folders,
            commands::browse::folder_items,
            commands::browse::folder_holds,
            commands::browse::sorting_items,
            commands::trash::trash_listing,
            commands::browse::library_totals,
            commands::search::read_query,
            commands::search::search,
            commands::search::search_suggestions,
            commands::trash::restore_items,
            commands::places::set_folder_favorite,
            commands::browse::folder_detail,
            commands::browse::set_folder_status,
            commands::browse::set_folder_note,
            commands::browse::folder_cover_choices,
            commands::browse::set_folder_cover,
            commands::tags::tag_offers,
            commands::tags::add_folder_tag,
            commands::tags::remove_folder_tag,
            commands::tags::label_key_offers,
            commands::tags::label_value_offers,
            commands::tags::set_folder_label,
            commands::places::favourite_places,
            commands::places::destination_keys,
            commands::places::set_destination_key,
            commands::places::remove_destination_key,
            commands::tags::item_tags,
            commands::tags::add_item_tag,
            commands::tags::remove_item_tag,
            commands::tags::selection_tag_coverage,
            commands::tags::add_items_tag,
            commands::tags::remove_items_tag,
            commands::tags::list_tags,
            commands::tags::rename_tag,
            commands::tags::merge_tags,
            commands::tags::delete_tag,
            commands::tags::label_key_clashes,
            commands::tags::rename_label_key,
            commands::tags::merge_label_keys,
            commands::tags::delete_label_key,
            commands::tags::rename_label_value,
            commands::tags::merge_label_values,
            commands::tags::delete_label_value,
            commands::items::item_detail,
            commands::items::items_detail,
            commands::items::item_path,
            commands::items::set_item_favorite,
            commands::items::reveal_item,
            commands::items::open_item,
            commands::items::copy_items,
            commands::items::copy_item_paths,
            commands::jobs::start_index,
            commands::jobs::index_progress,
            commands::jobs::index_failures,
            commands::jobs::retry_failed_jobs,
            commands::backups::list_backups,
            commands::backups::back_up_now,
            commands::backups::restore_backup,
            commands::backups::restore_forgets,
            commands::backups::set_backups_kept,
            commands::backups::launch_backup_refusal,
            commands::jobs::ui_preferences,
            commands::jobs::set_ui_preferences,
            commands::jobs::dress_window,
            commands::jobs::set_interface_size,
        ])
        .build(tauri::generate_context!())
        .expect("Filmstrip failed to start");

    app.run(|app, event| {
        if let RunEvent::Exit = event
            && let Some(state) = app.try_state::<commands::AppState>()
        {
            state.queue.stop();
        }
    });
}

/// Everything before the window shows, and the window. A failure here is said in a message box.
fn start(app: &mut tauri::App) -> Result<(), launch::Failure> {
    fs::paths::ensure_app_dirs()?;
    let db_path = fs::paths::db_path()?;
    let thumbs = fs::paths::thumbs_dir()?;
    let conn = launch::open_index(&db_path)?;

    // The window may load files from the sources and the thumbnail cache, and a trashed
    // file only once the pane shows it; and nothing else.
    let scope = app.asset_protocol_scope();
    scope.allow_directory(&thumbs, true)?;
    for source in db::sources::list(&conn)? {
        scope.allow_directory(&source.root, true)?;
    }

    // Looked for once, at launch. DECISIONS.md "Video and ffmpeg".
    let ffmpeg = media::ffmpeg::Ffmpeg::discover(&config::app_dir()?.join("tools"));
    match &ffmpeg {
        Some(found) => eprintln!("ffmpeg: {}", found.location().display()),
        None => eprintln!("ffmpeg: not found, so videos wait"),
    }

    let backups = fs::backups::Shelf::new(fs::paths::backups_dir()?);
    // Beside the executable, never in the user's profile.
    // DECISIONS.md "Nothing outside the app folder".
    let webview_dir = config::app_data_dir()?.join("webview");

    let handle = app.handle().clone();
    let announcer = app.handle().clone();
    let exporter = app.handle().clone();
    let mover = app.handle().clone();
    let deleter = app.handle().clone();
    let undoer = app.handle().clone();
    let redoer = app.handle().clone();
    let queue = jobs::JobQueue::start(
        db_path.clone(),
        thumbs.clone(),
        ffmpeg,
        jobs::Listeners {
            report: Box::new(move |progress| {
                let _ = handle.emit(jobs::PROGRESS_EVENT, progress);
            }),
            copied: Box::new(move |copied| {
                let _ = announcer.emit(jobs::COPIED_EVENT, copied);
            }),
            exported: Box::new(move |exported| {
                let _ = exporter.emit(jobs::EXPORTED_EVENT, exported);
            }),
            moved: Box::new(move |moved| {
                let _ = mover.emit(jobs::MOVED_EVENT, moved);
            }),
            deleted: Box::new(move |deleted| {
                let _ = deleter.emit(jobs::DELETED_EVENT, deleted);
            }),
            undone: Box::new(move |undid| {
                let _ = undoer.emit(jobs::UNDONE_EVENT, undid);
            }),
            redone: Box::new(move |redid| {
                let _ = redoer.emit(jobs::REDONE_EVENT, redid);
            }),
        },
    );
    back_up_at_launch(app.handle().clone(), &backups, db_path.clone());
    app.manage(commands::AppState {
        db: db_path,
        thumbs,
        queue: std::sync::Arc::new(queue),
        backups,
    });

    #[cfg(debug_assertions)]
    let args = format!("{WEBVIEW_ARGS} --remote-debugging-port={DEBUG_PORT}");
    #[cfg(not(debug_assertions))]
    let args = WEBVIEW_ARGS.to_owned();

    // Hidden until it has its colour, which for System is only known once there is a window to ask.
    let config = config::Config::load();
    let theme = config.theme();
    let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
        .title("Filmstrip")
        .inner_size(1280.0, 820.0)
        .decorations(false)
        .shadow(true)
        .data_directory(webview_dir)
        .additional_browser_args(&args)
        .theme(theme.frame())
        .initialization_script(theme.first_paint())
        .visible(false)
        .build()?;
    theme::dress(&window, theme)?;
    window::open(&window, &config)?;
    window.show()?;
    Ok(())
}

/// Once the library has opened, a backup when the newest is over a day old, off the window's
/// thread. A refusal is said at the foot of navigation, and the app opens as ever.
fn back_up_at_launch(
    app: tauri::AppHandle,
    shelf: &fs::backups::Shelf,
    db_path: std::path::PathBuf,
) {
    let dir = shelf.dir.clone();
    let writing = shelf.writing();
    let taking = shelf.taking();
    let launched = shelf.launched();
    std::thread::spawn(move || {
        let taken = (|| -> error::Result<()> {
            fs::backups::clear_parts(&dir)?;
            if !fs::backups::due(&dir)? {
                return Ok(());
            }
            let _writing = writing
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            let _taking = fs::backups::Taking::new(taking);
            let conn = db::open(&db_path)?;
            let keep = config::Config::load().backups_kept();
            fs::backups::back_up(&conn, &dir, fs::backups::Taken::Launch, keep)?;
            Ok(())
        })();
        launched(taken.err().as_ref().map(error::Reason::of));
        let _ = app.emit(commands::BACKUPS_CHANGED_EVENT, ());
    });
}

/// Holds a timing test's elapsed time under its bound, and prints both, so a pass shows its margin.
#[cfg(test)]
pub(crate) fn within(what: &str, took: std::time::Duration, bound: std::time::Duration) {
    println!("{what}: {took:?} of {bound:?}");
    assert!(took < bound, "{what} took {took:?}, over {bound:?}");
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    #[test]
    fn a_timing_test_passes_under_its_bound() {
        crate::within(
            "a call",
            Duration::from_millis(499),
            Duration::from_millis(500),
        );
    }

    #[test]
    #[should_panic(expected = "a call took 500ms, over 500ms")]
    fn a_timing_test_fails_at_its_bound() {
        crate::within(
            "a call",
            Duration::from_millis(500),
            Duration::from_millis(500),
        );
    }

    fn minor(version: &str) -> &str {
        let end = version
            .match_indices('.')
            .nth(1)
            .map_or(version.len(), |(at, _)| at);
        &version[..end]
    }

    #[test]
    fn the_tauri_crate_and_its_npm_packages_share_a_minor_release() {
        let package: serde_json::Value =
            serde_json::from_str(include_str!("../../package.json")).unwrap();
        for name in ["@tauri-apps/api", "@tauri-apps/cli"] {
            let npm = package["devDependencies"][name]
                .as_str()
                .or_else(|| package["dependencies"][name].as_str())
                .unwrap_or_else(|| panic!("package.json names {name}"));
            assert_eq!(
                minor(npm),
                minor(tauri::VERSION),
                "{name} {npm} against the tauri crate {}; tauri build refuses a mismatch",
                tauri::VERSION
            );
        }
    }
}
