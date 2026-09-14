//! Hooks globales de bajo nivel (`WH_KEYBOARD_LL` / `WH_MOUSE_LL`).
//!
//! El callback del hook debe devolver en pocos milisegundos o Windows lo
//! desinstala, así que solo empaqueta el evento y lo envía por un canal; todo
//! el procesamiento ocurre en otro hilo. Los eventos inyectados por software
//! (incluidos los de Viper) se descartan para evitar bucles de realimentación.

use crate::models::MouseButton;
use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
use std::sync::mpsc::Sender;
use std::sync::OnceLock;
use std::thread;
use std::time::Instant;
use windows::Win32::Foundation::{LPARAM, LRESULT, POINT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, DispatchMessageW, GetAncestor, GetForegroundWindow, GetMessageW, SetWindowsHookExW,
    TranslateMessage, WindowFromPoint, GA_ROOT, HC_ACTION, KBDLLHOOKSTRUCT, LLKHF_INJECTED, LLMHF_INJECTED, MSG,
    MSLLHOOKSTRUCT, WH_KEYBOARD_LL, WH_MOUSE_LL, WM_KEYDOWN, WM_KEYUP, WM_LBUTTONDOWN, WM_LBUTTONUP, WM_MBUTTONDOWN,
    WM_MBUTTONUP, WM_MOUSEMOVE, WM_MOUSEWHEEL, WM_RBUTTONDOWN, WM_RBUTTONUP, WM_SYSKEYDOWN, WM_SYSKEYUP,
    WM_XBUTTONDOWN, WM_XBUTTONUP,
};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum RawEvent {
    Key { vk: u16, down: bool, own_window: bool },
    Button { button: MouseButton, down: bool, x: i32, y: i32, own_window: bool },
    Move { x: i32, y: i32 },
    Wheel { delta: i32, own_window: bool },
}

/// Evento con la marca de tiempo tomada dentro del propio hook.
pub type TimedEvent = (Instant, RawEvent);

static SENDER: OnceLock<Sender<TimedEvent>> = OnceLock::new();
/// Solo se reenvían movimientos cuando alguien los necesita (grabación).
static WANT_MOVES: AtomicBool = AtomicBool::new(false);
/// HWND de la ventana principal, para distinguir entradas sobre la propia app.
static OWN_WINDOW: AtomicIsize = AtomicIsize::new(0);

pub fn set_capture_moves(enabled: bool) {
    WANT_MOVES.store(enabled, Ordering::Relaxed);
}

pub fn set_own_window(hwnd: isize) {
    OWN_WINDOW.store(hwnd, Ordering::Relaxed);
}

/// Instala los hooks en un hilo dedicado con su propio bucle de mensajes.
pub fn install(sender: Sender<TimedEvent>) -> Result<(), String> {
    SENDER.set(sender).map_err(|_| "los hooks ya estaban instalados".to_string())?;
    let (ready_tx, ready_rx) = std::sync::mpsc::channel::<Result<(), String>>();

    thread::Builder::new()
        .name("viper-input-hook".into())
        .spawn(move || unsafe {
            let module = GetModuleHandleW(None).ok().map(|m| m.into());
            let keyboard = SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard_proc), module, 0);
            let mouse = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_proc), module, 0);
            if let Err(err) = keyboard.as_ref().and(mouse.as_ref()) {
                let _ = ready_tx.send(Err(format!("no se pudo instalar el hook de entrada: {err}")));
                return;
            }
            let _ = ready_tx.send(Ok(()));

            let mut msg = MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        })
        .map_err(|e| e.to_string())?;

    ready_rx.recv().map_err(|e| e.to_string())?
}

fn emit(event: RawEvent) {
    if let Some(sender) = SENDER.get() {
        let _ = sender.send((Instant::now(), event));
    }
}

fn is_own_window_focused() -> bool {
    let own = OWN_WINDOW.load(Ordering::Relaxed);
    own != 0 && unsafe { GetForegroundWindow() }.0 as isize == own
}

fn is_own_window_at(point: POINT) -> bool {
    let own = OWN_WINDOW.load(Ordering::Relaxed);
    if own == 0 {
        return false;
    }
    unsafe {
        let hwnd = WindowFromPoint(point);
        GetAncestor(hwnd, GA_ROOT).0 as isize == own
    }
}

unsafe extern "system" fn keyboard_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        let info = &*(lparam.0 as *const KBDLLHOOKSTRUCT);
        let injected = (info.flags.0 & LLKHF_INJECTED.0) != 0;
        if !injected {
            let down = match wparam.0 as u32 {
                WM_KEYDOWN | WM_SYSKEYDOWN => Some(true),
                WM_KEYUP | WM_SYSKEYUP => Some(false),
                _ => None,
            };
            if let Some(down) = down {
                emit(RawEvent::Key { vk: info.vkCode as u16, down, own_window: is_own_window_focused() });
            }
        }
    }
    CallNextHookEx(None, code, wparam, lparam)
}

unsafe extern "system" fn mouse_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        let info = &*(lparam.0 as *const MSLLHOOKSTRUCT);
        let injected = (info.flags & LLMHF_INJECTED) != 0;
        if !injected {
            let (x, y) = (info.pt.x, info.pt.y);
            let x_button = || if (info.mouseData >> 16) & 0xFFFF == 2 { MouseButton::X2 } else { MouseButton::X1 };
            let button_event = |button: MouseButton, down: bool| RawEvent::Button {
                button,
                down,
                x,
                y,
                own_window: is_own_window_at(info.pt),
            };
            let event = match wparam.0 as u32 {
                WM_MOUSEMOVE if WANT_MOVES.load(Ordering::Relaxed) => Some(RawEvent::Move { x, y }),
                WM_LBUTTONDOWN => Some(button_event(MouseButton::Left, true)),
                WM_LBUTTONUP => Some(button_event(MouseButton::Left, false)),
                WM_RBUTTONDOWN => Some(button_event(MouseButton::Right, true)),
                WM_RBUTTONUP => Some(button_event(MouseButton::Right, false)),
                WM_MBUTTONDOWN => Some(button_event(MouseButton::Middle, true)),
                WM_MBUTTONUP => Some(button_event(MouseButton::Middle, false)),
                WM_XBUTTONDOWN => Some(button_event(x_button(), true)),
                WM_XBUTTONUP => Some(button_event(x_button(), false)),
                WM_MOUSEWHEEL => Some(RawEvent::Wheel {
                    delta: ((info.mouseData >> 16) & 0xFFFF) as u16 as i16 as i32,
                    own_window: is_own_window_at(info.pt),
                }),
                _ => None,
            };
            if let Some(event) = event {
                emit(event);
            }
        }
    }
    CallNextHookEx(None, code, wparam, lparam)
}
