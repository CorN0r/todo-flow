use std::cell::RefCell;

use tauri::WebviewWindow;
use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{
    GetLastError, SetLastError, ERROR_SUCCESS, HWND, LPARAM, LRESULT, WPARAM,
};
use windows::Win32::UI::Accessibility::{SetWinEventHook, UnhookWinEvent, HWINEVENTHOOK};
use windows::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
use windows::Win32::UI::WindowsAndMessaging::*;

use super::Change;

const REFERENCE_TITLE: PCWSTR = w!("TodoFlow desktop note reference");
const POLL_TIMER: usize = 1;
const FOREGROUND_TIMER: usize = 2;
const NOTE_SUBCLASS: usize = 1;
const LAYER_FLAGS: SET_WINDOW_POS_FLAGS = SET_WINDOW_POS_FLAGS(
    SWP_NOMOVE.0 | SWP_NOSIZE.0 | SWP_NOACTIVATE.0 | SWP_NOOWNERZORDER.0 | SWP_NOSENDCHANGING.0,
);

#[derive(Clone, Copy, PartialEq, Eq)]
enum Layer {
    Normal,
    BelowApps(HWND),
    AboveDesktop(HWND),
}

struct DesktopNotes {
    reference: HWND,
    foreground_hook: HWINEVENTHOOK,
    visible_notes: Vec<HWND>,
    applied: Option<Layer>,
}

// The reference window, WinEvent callbacks and the Tauri windows share the UI thread.
thread_local! {
    static DESKTOP_NOTES: RefCell<Option<DesktopNotes>> = const { RefCell::new(None) };
}

pub(super) fn apply(
    window: &WebviewWindow,
    change: Change,
) -> Result<(), Box<dyn std::error::Error>> {
    let hwnd = HWND(window.hwnd()?.0);
    let (always_on_top, show, focus) = match change {
        Change::Show {
            always_on_top,
            focus,
        } => (always_on_top, true, focus),
        Change::SetAlwaysOnTop(always_on_top) => (always_on_top, false, false),
        Change::Hide => {
            forget(hwnd);
            unsafe {
                let _ = ShowWindow(hwnd, SW_HIDE);
            }
            return Ok(());
        }
    };

    configure_note(hwnd, !always_on_top)?;
    if always_on_top {
        forget(hwnd);
        if show && unsafe { IsIconic(hwnd).as_bool() } {
            unsafe {
                let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            }
        }
        place(hwnd, HWND_TOPMOST, show)?;
        if focus {
            unsafe {
                let _ = SetForegroundWindow(hwnd);
            }
        }
    } else if show || unsafe { IsWindowVisible(hwnd).as_bool() } {
        track(hwnd)?;
        if refresh(Some(hwnd)).is_err() {
            // Keep the note available while the next check retries its desktop placement.
            place(hwnd, HWND_NOTOPMOST, show)?;
        }
    } else {
        place(hwnd, HWND_NOTOPMOST, false)?;
    }
    Ok(())
}

fn configure_note(hwnd: HWND, embedded: bool) -> windows::core::Result<()> {
    unsafe {
        if !SetWindowSubclass(hwnd, Some(note_proc), NOTE_SUBCLASS, usize::from(embedded)).as_bool()
        {
            return Err(windows::core::Error::from_win32());
        }
        let old = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let new = (old & !(WS_EX_APPWINDOW.0 as isize)) | WS_EX_TOOLWINDOW.0 as isize;
        if new != old {
            SetLastError(ERROR_SUCCESS);
            let previous = SetWindowLongPtrW(hwnd, GWL_EXSTYLE, new);
            if previous == 0 && GetLastError() != ERROR_SUCCESS {
                return Err(windows::core::Error::from_win32());
            }
            SetWindowPos(
                hwnd,
                None,
                0,
                0,
                0,
                0,
                LAYER_FLAGS | SWP_NOZORDER | SWP_FRAMECHANGED,
            )?;
        }
    }
    Ok(())
}

unsafe extern "system" fn note_proc(
    hwnd: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    id: usize,
    embedded: usize,
) -> LRESULT {
    match message {
        WM_WINDOWPOSCHANGING if embedded != 0 => {
            // A click or a title-bar drag can activate a note without lifting it over apps.
            let position = &mut *(lparam.0 as *mut WINDOWPOS);
            position.flags |= SWP_NOZORDER;
        }
        WM_STYLECHANGING if wparam.0 as i32 == GWL_EXSTYLE.0 => {
            let styles = &mut *(lparam.0 as *mut STYLESTRUCT);
            styles.styleNew = (styles.styleNew & !WS_EX_APPWINDOW.0) | WS_EX_TOOLWINDOW.0;
        }
        WM_NCDESTROY => {
            forget(hwnd);
            let _ = RemoveWindowSubclass(hwnd, Some(note_proc), id);
        }
        _ => {}
    }
    DefSubclassProc(hwnd, message, wparam, lparam)
}

fn track(note: HWND) -> windows::core::Result<()> {
    if DESKTOP_NOTES.with_borrow(Option::is_none) {
        let reference = unsafe {
            CreateWindowExW(
                WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
                w!("Static"),
                REFERENCE_TITLE,
                WS_POPUP | WS_DISABLED,
                0,
                0,
                0,
                0,
                None,
                None,
                None,
                None,
            )?
        };
        let foreground_hook = unsafe {
            SetWinEventHook(
                EVENT_SYSTEM_FOREGROUND,
                EVENT_SYSTEM_FOREGROUND,
                None,
                Some(foreground_changed),
                0,
                0,
                WINEVENT_OUTOFCONTEXT,
            )
        };
        DESKTOP_NOTES.replace(Some(DesktopNotes {
            reference,
            foreground_hook,
            visible_notes: Vec::new(),
            applied: None,
        }));
    }

    let start_timer = DESKTOP_NOTES.with_borrow_mut(|state| {
        let state = state.as_mut()?;
        let was_empty = state.visible_notes.is_empty();
        if !state.visible_notes.contains(&note) {
            state.visible_notes.push(note);
        }
        was_empty.then_some(state.reference)
    });
    if let Some(reference) = start_timer {
        let started = place(reference, HWND_BOTTOM, false).and_then(|()| {
            if unsafe { SetTimer(Some(reference), POLL_TIMER, 150, Some(check_desktop)) } != 0 {
                Ok(())
            } else {
                Err(windows::core::Error::from_win32())
            }
        });
        if let Err(error) = started {
            forget(note);
            return Err(error);
        }
    }
    Ok(())
}

fn forget(note: HWND) {
    let stop_timers = DESKTOP_NOTES.with_borrow_mut(|state| {
        let state = state.as_mut()?;
        let index = state
            .visible_notes
            .iter()
            .position(|&window| window == note)?;
        state.visible_notes.remove(index);
        if state.visible_notes.is_empty() {
            state.applied = None;
            return Some(state.reference);
        }
        None
    });
    if let Some(reference) = stop_timers {
        stop_checks(reference);
    }
}

fn stop_checks(reference: HWND) {
    unsafe {
        let _ = KillTimer(Some(reference), POLL_TIMER);
        let _ = KillTimer(Some(reference), FOREGROUND_TIMER);
    }
}

pub(crate) fn shutdown() {
    if let Some(state) = DESKTOP_NOTES.take() {
        stop_checks(state.reference);
        if !state.foreground_hook.0.is_null() {
            unsafe {
                let _ = UnhookWinEvent(state.foreground_hook);
            }
        }
    }
}

unsafe extern "system" fn foreground_changed(
    _: HWINEVENTHOOK,
    _: u32,
    _: HWND,
    _: i32,
    _: i32,
    _: u32,
    _: u32,
) {
    let reference = DESKTOP_NOTES.with_borrow(|state| {
        let state = state.as_ref()?;
        (!state.visible_notes.is_empty()).then_some(state.reference)
    });
    if let Some(reference) = reference {
        // Explorer can reorder its windows just after announcing the foreground change.
        SetTimer(Some(reference), FOREGROUND_TIMER, 16, Some(check_desktop));
    }
}

unsafe extern "system" fn check_desktop(hwnd: HWND, _: u32, timer: usize, _: u32) {
    if timer == FOREGROUND_TIMER {
        let _ = KillTimer(Some(hwnd), timer);
    }
    let _ = refresh(None);
}

fn refresh(show_or_reposition: Option<HWND>) -> windows::core::Result<()> {
    let state = DESKTOP_NOTES.with_borrow(|state| {
        let state = state.as_ref()?;
        (!state.visible_notes.is_empty())
            .then(|| (state.reference, state.visible_notes.clone(), state.applied))
    });
    let Some((reference, mut notes, applied)) = state else {
        return Ok(());
    };
    let layer = desktop_layer(reference, &notes);
    let wants_topmost = matches!(layer, Layer::AboveDesktop(_));
    if wants_topmost {
        notes.reverse();
    }
    let mut raised_anchor = None;
    let mut failed = false;
    let mut result = Ok(());
    for &note in &notes {
        let requested = show_or_reposition == Some(note);
        let minimized = unsafe { IsIconic(note).as_bool() };
        let visible = unsafe { IsWindowVisible(note).as_bool() };
        let topmost = is_topmost(note);
        if !requested && applied == Some(layer) && !minimized && visible && topmost == wants_topmost
        {
            continue;
        }
        if minimized {
            unsafe {
                let _ = ShowWindow(note, SW_SHOWNOACTIVATE);
            }
        }
        let moved = match layer {
            Layer::Normal => place(note, HWND_NOTOPMOST, !visible),
            Layer::BelowApps(_) => place(note, HWND_BOTTOM, !visible),
            Layer::AboveDesktop(host) => {
                let anchor = *raised_anchor.get_or_insert_with(|| backmost_topmost(host, &notes));
                place(note, HWND_TOPMOST, !visible).map(|()| {
                    if anchor != HWND_TOPMOST {
                        let _ = place(note, anchor, false);
                    }
                })
            }
        };
        if moved.is_err() {
            failed = true;
            if requested {
                result = moved;
            }
        }
    }

    DESKTOP_NOTES.with_borrow_mut(|state| {
        if let Some(state) = state.as_mut() {
            state.applied = (!failed).then_some(layer);
        }
    });
    result
}

fn place(hwnd: HWND, after: HWND, show: bool) -> windows::core::Result<()> {
    let flags = if show {
        LAYER_FLAGS | SWP_SHOWWINDOW
    } else {
        LAYER_FLAGS
    };
    unsafe { SetWindowPos(hwnd, Some(after), 0, 0, 0, 0, flags) }
}

fn extended_style(hwnd: HWND) -> u32 {
    unsafe { GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32 }
}

fn is_topmost(hwnd: HWND) -> bool {
    extended_style(hwnd) & WS_EX_TOPMOST.0 != 0
}

fn backmost_topmost(host: HWND, notes: &[HWND]) -> HWND {
    let mut next = host;
    for _ in 0..1024 {
        let Ok(previous) = (unsafe { GetWindow(next, GW_HWNDPREV) }) else {
            break;
        };
        if !notes.contains(&previous) && is_topmost(previous) {
            return previous;
        }
        next = previous;
    }
    HWND_TOPMOST
}

fn desktop_layer(reference: HWND, notes: &[HWND]) -> Layer {
    unsafe {
        let shell = GetShellWindow();
        let Some(host) = desktop_icons_host(shell) else {
            return Layer::Normal;
        };
        // Explorer normally sits below our bottommost reference. Show Desktop moves the
        // icon host above it, which stays detectable when a note itself receives focus.
        let desktop_raised =
            FindWindowExW(None, Some(host), w!("Static"), REFERENCE_TITLE).ok() == Some(reference);
        let foreground = GetForegroundWindow();
        let ordinary_app_is_active = !foreground.is_invalid()
            && foreground != shell
            && foreground != host
            && !notes.contains(&foreground)
            && IsWindowVisible(foreground).as_bool()
            && !IsIconic(foreground).as_bool()
            && extended_style(foreground) & (WS_EX_TOOLWINDOW.0 | WS_EX_TOPMOST.0) == 0;
        if desktop_raised && !ordinary_app_is_active {
            Layer::AboveDesktop(host)
        } else {
            Layer::BelowApps(host)
        }
    }
}

unsafe fn desktop_icons_host(shell: HWND) -> Option<HWND> {
    if shell.is_invalid() {
        return None;
    }
    if IsWindowVisible(shell).as_bool() && has_desktop_icons(shell) {
        return Some(shell);
    }
    let mut shell_pid = 0;
    GetWindowThreadProcessId(shell, Some(&mut shell_pid));
    if shell_pid == 0 {
        return None;
    }
    // The raised desktop uses Progman children on current Windows builds. The legacy shell
    // can put the icon view in a top-level WorkerW. Wallpaper-only WorkerW windows are skipped.
    for parent in [Some(shell), None] {
        let mut after = None;
        while let Ok(worker) = FindWindowExW(parent, after, w!("WorkerW"), PCWSTR::null()) {
            let mut worker_pid = 0;
            GetWindowThreadProcessId(worker, Some(&mut worker_pid));
            if worker_pid == shell_pid
                && IsWindowVisible(worker).as_bool()
                && has_desktop_icons(worker)
            {
                return Some(parent.unwrap_or(worker));
            }
            after = Some(worker);
        }
    }
    None
}

unsafe fn has_desktop_icons(hwnd: HWND) -> bool {
    FindWindowExW(Some(hwnd), None, w!("SHELLDLL_DefView"), PCWSTR::null()).is_ok()
}
