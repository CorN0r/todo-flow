use tauri::WebviewWindow;

#[cfg(target_os = "windows")]
mod windows;

#[cfg(target_os = "windows")]
pub(crate) use self::windows::shutdown;

#[derive(Clone, Copy)]
enum Change {
    Show { always_on_top: bool, focus: bool },
    Hide,
    SetAlwaysOnTop(bool),
}

pub(crate) fn show(window: &WebviewWindow, always_on_top: bool, focus: bool) {
    apply(
        window,
        Change::Show {
            always_on_top,
            focus,
        },
    );
}

pub(crate) fn hide(window: &WebviewWindow) {
    apply(window, Change::Hide);
}

pub(crate) fn set_always_on_top(window: &WebviewWindow, always_on_top: bool) {
    apply(window, Change::SetAlwaysOnTop(always_on_top));
}

fn apply(window: &WebviewWindow, change: Change) {
    #[cfg(target_os = "windows")]
    {
        let note = window.clone();
        if window
            .run_on_main_thread(move || match windows::apply(&note, change) {
                Ok(()) => {}
                Err(error) => {
                    eprintln!("Failed to update desktop note {}: {error}", note.label());
                    apply_tauri(&note, change);
                }
            })
            .is_ok()
        {
            return;
        }
    }

    apply_tauri(window, change);
}

fn apply_tauri(window: &WebviewWindow, change: Change) {
    match change {
        Change::Show {
            always_on_top,
            focus,
        } => {
            let _ = window.set_always_on_top(always_on_top);
            let _ = window.show();
            if focus {
                let _ = window.set_focus();
            }
        }
        Change::Hide => {
            let _ = window.hide();
        }
        Change::SetAlwaysOnTop(on) => {
            let _ = window.set_always_on_top(on);
        }
    }
}
