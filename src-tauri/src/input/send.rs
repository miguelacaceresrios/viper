//! Inyección de entrada con `SendInput`.
//!
//! Las teclas se envían por *scancode* (no solo por código virtual) para que
//! funcionen en juegos que leen el teclado vía DirectInput / Raw Input.

use crate::models::MouseButton;
use std::mem::size_of;
use windows::Win32::Foundation::POINT;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    MapVirtualKeyW, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, INPUT_MOUSE, KEYBDINPUT, KEYBD_EVENT_FLAGS,
    KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, KEYEVENTF_SCANCODE, MAPVK_VK_TO_VSC_EX, MOUSEEVENTF_ABSOLUTE,
    MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP, MOUSEEVENTF_MOVE,
    MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP, MOUSEEVENTF_VIRTUALDESK, MOUSEEVENTF_WHEEL, MOUSEEVENTF_XDOWN,
    MOUSEEVENTF_XUP, MOUSEINPUT, MOUSE_EVENT_FLAGS, VIRTUAL_KEY,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetCursorPos, GetSystemMetrics, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN,
};

const XBUTTON1: u32 = 0x0001;
const XBUTTON2: u32 = 0x0002;

fn mouse_input(flags: MOUSE_EVENT_FLAGS, dx: i32, dy: i32, data: u32) -> INPUT {
    INPUT {
        r#type: INPUT_MOUSE,
        Anonymous: INPUT_0 {
            mi: MOUSEINPUT { dx, dy, mouseData: data, dwFlags: flags, time: 0, dwExtraInfo: 0 },
        },
    }
}

fn key_input(vk: u16, up: bool) -> INPUT {
    // MAPVK_VK_TO_VSC_EX devuelve 0xE0xx para teclas extendidas (flechas, Supr, Inicio...).
    let scan_ex = unsafe { MapVirtualKeyW(vk as u32, MAPVK_VK_TO_VSC_EX) };
    let mut flags = KEYBD_EVENT_FLAGS(0);
    let (wvk, scan) = if scan_ex == 0 {
        // Sin scancode conocido: recurrimos al código virtual.
        (VIRTUAL_KEY(vk), 0u16)
    } else {
        flags |= KEYEVENTF_SCANCODE;
        if scan_ex & 0xFF00 == 0xE000 {
            flags |= KEYEVENTF_EXTENDEDKEY;
        }
        (VIRTUAL_KEY(0), (scan_ex & 0xFF) as u16)
    };
    if up {
        flags |= KEYEVENTF_KEYUP;
    }
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT { wVk: wvk, wScan: scan, dwFlags: flags, time: 0, dwExtraInfo: 0 },
        },
    }
}

fn button_flags(button: MouseButton, up: bool) -> (MOUSE_EVENT_FLAGS, u32) {
    match (button, up) {
        (MouseButton::Left, false) => (MOUSEEVENTF_LEFTDOWN, 0),
        (MouseButton::Left, true) => (MOUSEEVENTF_LEFTUP, 0),
        (MouseButton::Right, false) => (MOUSEEVENTF_RIGHTDOWN, 0),
        (MouseButton::Right, true) => (MOUSEEVENTF_RIGHTUP, 0),
        (MouseButton::Middle, false) => (MOUSEEVENTF_MIDDLEDOWN, 0),
        (MouseButton::Middle, true) => (MOUSEEVENTF_MIDDLEUP, 0),
        (MouseButton::X1, false) => (MOUSEEVENTF_XDOWN, XBUTTON1),
        (MouseButton::X1, true) => (MOUSEEVENTF_XUP, XBUTTON1),
        (MouseButton::X2, false) => (MOUSEEVENTF_XDOWN, XBUTTON2),
        (MouseButton::X2, true) => (MOUSEEVENTF_XUP, XBUTTON2),
    }
}

fn mouse_button_input(button: MouseButton, up: bool) -> INPUT {
    let (flags, data) = button_flags(button, up);
    mouse_input(flags, 0, 0, data)
}

fn send(inputs: &[INPUT]) {
    if inputs.is_empty() {
        return;
    }
    unsafe {
        SendInput(inputs, size_of::<INPUT>() as i32);
    }
}

pub fn mouse_down(button: MouseButton) {
    send(&[mouse_button_input(button, false)]);
}

pub fn mouse_up(button: MouseButton) {
    send(&[mouse_button_input(button, true)]);
}

/// Clic instantáneo (bajar + soltar) en una sola llamada atómica.
pub fn mouse_tap(button: MouseButton, times: usize) {
    let mut batch = Vec::with_capacity(times * 2);
    for _ in 0..times {
        batch.push(mouse_button_input(button, false));
        batch.push(mouse_button_input(button, true));
    }
    send(&batch);
}

pub fn key_down(vk: u16) {
    send(&[key_input(vk, false)]);
}

pub fn key_up(vk: u16) {
    send(&[key_input(vk, true)]);
}

pub fn key_tap(vk: u16, times: usize) {
    let mut batch = Vec::with_capacity(times * 2);
    for _ in 0..times {
        batch.push(key_input(vk, false));
        batch.push(key_input(vk, true));
    }
    send(&batch);
}

pub fn wheel(delta: i32) {
    send(&[mouse_input(MOUSEEVENTF_WHEEL, 0, 0, delta as u32)]);
}

/// Mueve el cursor a coordenadas absolutas de escritorio (soporta varios monitores).
pub fn move_to(x: i32, y: i32) {
    let (vx, vy, vw, vh) = unsafe {
        (
            GetSystemMetrics(SM_XVIRTUALSCREEN),
            GetSystemMetrics(SM_YVIRTUALSCREEN),
            GetSystemMetrics(SM_CXVIRTUALSCREEN).max(2),
            GetSystemMetrics(SM_CYVIRTUALSCREEN).max(2),
        )
    };
    let nx = (((x - vx) as i64 * 65535) / (vw - 1) as i64) as i32;
    let ny = (((y - vy) as i64 * 65535) / (vh - 1) as i64) as i32;
    send(&[mouse_input(MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK, nx, ny, 0)]);
}

/// Nombre de la tecla según la distribución de teclado activa (p. ej. "Ñ").
pub fn key_label(vk: u16) -> Option<String> {
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetKeyNameTextW, MAPVK_VK_TO_VSC};
    let scan = unsafe { MapVirtualKeyW(vk as u32, MAPVK_VK_TO_VSC) };
    if scan == 0 {
        return None;
    }
    let mut buffer = [0u16; 64];
    let len = unsafe { GetKeyNameTextW((scan << 16) as i32, &mut buffer) };
    (len > 0).then(|| String::from_utf16_lossy(&buffer[..len as usize]))
}

pub fn cursor_position() -> (i32, i32) {
    let mut point = POINT::default();
    unsafe {
        let _ = GetCursorPos(&mut point);
    }
    (point.x, point.y)
}
