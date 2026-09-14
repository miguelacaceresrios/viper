//! Perfiles incluidos de serie en la primera ejecución.

use crate::models::{
    ActivationMode, ClickerConfig, FireTarget, Hotkey, MouseButton, Profile, StopCondition, VK_F6,
};

const VK_1: u16 = 0x31;
const VK_E: u16 = 0x45;

fn profile(id: &str, name: &str, game: &str, matches: &str, notes: &str, config: ClickerConfig) -> Profile {
    Profile {
        id: id.into(),
        name: name.into(),
        game: game.into(),
        match_process: matches.into(),
        notes: notes.into(),
        config,
        updated_at: 0,
    }
}

pub fn default_profiles() -> Vec<Profile> {
    let base = ClickerConfig { hotkey: Hotkey::key(VK_F6), ..ClickerConfig::default() };
    vec![
        profile(
            "preset_pvp",
            "PvP humanizado",
            "Minecraft",
            "javaw.exe",
            "Cadencia de 12 CPS con variación del 25% para un ritmo natural. Revisa las reglas del servidor.",
            ClickerConfig { cps: 12.0, jitter: 0.25, hold_ms: 8, ..base.clone() },
        ),
        profile(
            "preset_idle",
            "Clicker turbo",
            "Cookie Clicker / idle games",
            "",
            "Máxima velocidad para juegos incrementales. Mueve el cursor a la esquina superior izquierda para parar.",
            ClickerConfig { cps: 500.0, ..base.clone() },
        ),
        profile(
            "preset_afk",
            "Farmeo AFK",
            "Roblox simulators",
            "robloxplayerbeta.exe",
            "Clics lentos y sostenidos (25 ms) que la mayoría de motores registran correctamente.",
            ClickerConfig { cps: 8.0, hold_ms: 25, jitter: 0.1, ..base.clone() },
        ),
        profile(
            "preset_skill",
            "Spam de habilidad",
            "MMO / RPG",
            "",
            "Pulsa la tecla 1 cuatro veces por segundo mientras mantienes el atajo.",
            ClickerConfig {
                cps: 4.0,
                target: FireTarget::Key { vk: VK_1 },
                hold_ms: 40,
                jitter: 0.15,
                mode: ActivationMode::Hold,
                ..base.clone()
            },
        ),
        profile(
            "preset_build",
            "Colocar bloques",
            "Sandbox / construcción",
            "",
            "Clic derecho a 10 CPS durante 30 segundos.",
            ClickerConfig {
                cps: 10.0,
                target: FireTarget::Mouse { button: MouseButton::Right },
                hold_ms: 15,
                stop: StopCondition::AfterSeconds { seconds: 30.0 },
                ..base.clone()
            },
        ),
        profile(
            "preset_loot",
            "Recoger objetos",
            "Survival / looter",
            "",
            "Interacción rápida con la tecla E, limitada a 200 pulsaciones.",
            ClickerConfig {
                cps: 15.0,
                target: FireTarget::Key { vk: VK_E },
                hold_ms: 20,
                stop: StopCondition::AfterClicks { count: 200 },
                ..base
            },
        ),
    ]
}
