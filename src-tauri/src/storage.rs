//! Persistencia en archivos JSON dentro del directorio de datos de la app.

use crate::error::AppResult;
use serde::de::DeserializeOwned;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

pub struct Storage {
    dir: PathBuf,
}

impl Storage {
    pub fn new(dir: impl Into<PathBuf>) -> AppResult<Self> {
        let dir = dir.into();
        fs::create_dir_all(&dir)?;
        Ok(Self { dir })
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    fn path(&self, name: &str) -> PathBuf {
        self.dir.join(format!("{name}.json"))
    }

    /// Carga un documento. Si no existe devuelve `None`; si está corrupto lo
    /// renombra a `.bak` para no perderlo y también devuelve `None`.
    pub fn load<T: DeserializeOwned>(&self, name: &str) -> Option<T> {
        let path = self.path(name);
        let raw = fs::read_to_string(&path).ok()?;
        match serde_json::from_str(&raw) {
            Ok(value) => Some(value),
            Err(err) => {
                log::warn!("{name}.json corrupto ({err}); se crea copia .bak");
                let _ = fs::rename(&path, path.with_extension("json.bak"));
                None
            }
        }
    }

    /// Escritura atómica: primero a un temporal y luego `rename`.
    pub fn save<T: Serialize>(&self, name: &str, value: &T) -> AppResult<()> {
        let path = self.path(name);
        let tmp = path.with_extension("json.tmp");
        fs::write(&tmp, serde_json::to_vec_pretty(value)?)?;
        fs::rename(&tmp, &path)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::Settings;

    fn temp_dir(tag: &str) -> PathBuf {
        std::env::temp_dir().join(format!("viper-test-{tag}-{}", crate::models::new_id("t")))
    }

    #[test]
    fn roundtrip_and_corruption_recovery() {
        let dir = temp_dir("storage");
        let storage = Storage::new(&dir).unwrap();
        assert!(storage.load::<Settings>("settings").is_none());

        let settings = Settings { always_on_top: true, ..Settings::default() };
        storage.save("settings", &settings).unwrap();
        assert_eq!(storage.load::<Settings>("settings"), Some(settings));

        fs::write(dir.join("settings.json"), "{ not json").unwrap();
        assert!(storage.load::<Settings>("settings").is_none());
        assert!(dir.join("settings.json.bak").exists());

        let _ = fs::remove_dir_all(dir);
    }
}
