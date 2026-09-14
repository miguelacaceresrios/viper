//! Capa de acceso a la entrada del sistema operativo (Windows).

pub mod hook;
pub mod send;
pub mod timer;

/// Distancia (px) a la esquina superior izquierda que activa el failsafe.
const FAILSAFE_RADIUS: i32 = 2;

/// `true` si el cursor está en la esquina superior izquierda del monitor principal.
pub fn failsafe_triggered() -> bool {
    let (x, y) = send::cursor_position();
    x <= FAILSAFE_RADIUS && y <= FAILSAFE_RADIUS && x >= 0 && y >= 0
}
