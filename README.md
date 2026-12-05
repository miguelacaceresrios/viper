<div align="center">

<img src="assets/banner.svg" alt="Viper" width="100%">

**Suite de automatización para juegos en Windows**
Autoclicker de precisión · Grabador de macros · Perfiles por juego · Test de CPS

[![CI](https://github.com/miguelacaceresrios/viper/actions/workflows/ci.yml/badge.svg)](https://github.com/miguelacaceresrios/viper/actions/workflows/ci.yml)
![Windows](https://img.shields.io/badge/plataforma-Windows%2010%20%7C%2011-0078D6?logo=windows)
![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-stable-000000?logo=rust)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
[![Licencia: MIT](https://img.shields.io/badge/licencia-MIT-green.svg)](LICENSE)

<br>

<a href="https://github.com/miguelacaceresrios/viper/releases/latest"><img src="https://img.shields.io/badge/Descargar_para_Windows-2bdc7a?style=for-the-badge&logo=windows&logoColor=04130a&labelColor=2bdc7a&color=1fae5e" alt="Descargar Viper para Windows" height="44"></a>

<sub>Windows 10 / 11 · 64 bits · se actualiza sola</sub>

<br><br>

<img src="assets/screenshot.png" alt="Pantalla del autoclicker de Viper" width="90%">

</div>

---

## Descarga e instalación

1. Entra a la [**última versión**](https://github.com/miguelacaceresrios/viper/releases/latest) y descarga `Viper_x.y.z_x64-setup.exe`.
2. Ábrelo. Se instala para tu usuario, sin pedir permisos de administrador.
3. Si Windows muestra _«Windows protegió su PC»_, pulsa **Más información → Ejecutar de todas formas**. Aparece porque el instalador no tiene un certificado de firma de código comercial.

Listo: Viper queda en el menú Inicio y, a partir de ahí, **se actualiza solo**. Cuando hay una versión nueva aparece un aviso en la barra lateral; un clic y se descarga, instala y reinicia.

> ¿Prefieres un `.msi` para instalar en varias PCs? También está en cada versión.

---

Viper es la evolución del antiguo _AutoClicker ULTRA_ en Python/Tkinter (conservado en [`legacy/`](legacy/autoclicker.py)).
El motor se reescribió en Rust sobre APIs nativas de Windows, y la interfaz es ahora una app de escritorio moderna.

## Funciones

### Autoclicker

- **Hasta 1000 CPS** con planificación por deadlines absolutos (sin deriva acumulada).
- **Temporizador de alta resolución**: waitable timer de Windows y _spin_ final de ~1 ms, con precisión sub-milisegundo sin ocupar un núcleo entero.
- **Ratón o teclado**: clic izquierdo, derecho, central, botones laterales (Mouse 4/5) o cualquier tecla.
- **Entrada por scancode**, compatible con juegos que leen el teclado mediante DirectInput o Raw Input.
- **Humanización**: variación aleatoria del intervalo (±0–50 %) que mantiene la cadencia media.
- **Pulsación sostenida** configurable, para motores que ignoran clics de 0 ms.
- **Modo alternar o mantener**: dispara mientras mantienes el atajo.
- **Posición**: sigue el cursor o fija un punto de la pantalla (compatible con varios monitores).
- **Parada automática** tras N clics o N segundos.
- **Telemetría en vivo**: CPS real, clics, tiempo y precisión respecto al objetivo.

### Macros

- Graba teclado y ratón **desde cualquier juego** con un atajo global.
- Descarta autorrepeticiones y eventos sobre la propia ventana de Viper.
- Normaliza la grabación: nunca quedan teclas ni botones bloqueados.
- Editor de eventos (esperas en ms), repeticiones (o bucle infinito), velocidad de 0.1× a 10× y atajo propio.
- Exportación e importación en JSON.

### Perfiles de juego

- Presets incluidos: PvP humanizado, clicker turbo, farmeo AFK, spam de habilidad, colocar bloques y recoger objetos.
- Guarda tu configuración por juego y compártela en JSON.
- **Cambio automático de perfil**: detecta el ejecutable en primer plano (`javaw.exe`, `robloxplayerbeta.exe`…) y aplica el perfil correspondiente. Nunca interrumpe una sesión en curso.

### Test de CPS

- Pruebas de 1, 5, 10, 30 y 60 s, con rangos, gráfica de ritmo y mejores marcas.
- Sirve también para medir la cadencia real del autoclicker.

### Seguridad

- **Parada de emergencia** global (F8 por defecto).
- **Failsafe de esquina**: llevar el cursor a la esquina superior izquierda detiene todo.
- **Cuenta atrás** al iniciar desde la ventana.
- **Bandeja del sistema**: cerrar la ventana minimiza a la bandeja y el atajo F6 sigue disponible en segundo plano; se sale del todo desde el menú de la bandeja.

## Rendimiento

El motor usa deadlines absolutos y un temporizador de alta resolución, así que no acumula deriva y el error por clic se mantiene en microsegundos. Medido con `npm run bench` (binario [`bench_timer`](src-tauri/examples/bench_timer.rs)) en Windows 11:

| CPS objetivo | Intervalo | Error medio | Error p99 | CPS reales |
| -----------: | --------: | ----------: | --------: | ---------: |
|           10 |    100 ms |    0.001 ms |  0.015 ms |       10.0 |
|           50 |     20 ms |    0.001 ms |  0.030 ms |       50.0 |
|          100 |     10 ms |    0.001 ms |  0.035 ms |      100.0 |
|          250 |      4 ms |    0.002 ms |  0.046 ms |      250.0 |
|          500 |      2 ms |    0.047 ms |  0.080 ms |      497.8 |
|         1000 |      1 ms |    0.011 ms |  0.111 ms |     1000.0 |

Para comparar: `time.sleep()` en Python (la versión `legacy/`) tiene una resolución de ~15 ms en Windows, unas mil veces peor a cadencias altas.

> Reproduce la tabla en tu máquina con `npm run bench`. Los resultados varían según la carga del sistema.

## Atajos por defecto

| Acción                    | Atajo |
| ------------------------- | ----- |
| Iniciar / detener clicker | `F6`  |
| Parada de emergencia      | `F8`  |
| Grabar / terminar macro   | `F9`  |

Se pueden reasignar a cualquier tecla, a combinaciones con Ctrl/Shift/Alt o a los botones laterales del ratón.
Un atajo sin modificadores también funciona con Shift o Ctrl pulsados (por ejemplo, al correr o agacharse en el juego).

## Arquitectura

```
├── src/                      Frontend (React + TypeScript)
│   ├── lib/                  Tipos, cliente IPC y formateo
│   ├── store/                Estado global (zustand)
│   ├── components/           UI reutilizable
│   └── pages/                Autoclicker, Macros, Perfiles, Test CPS, Ajustes
├── src-tauri/                Backend (Rust)
│   ├── examples/             Benchmark del temporizador (bench_timer)
│   └── src/
│       ├── input/            SendInput, hooks de bajo nivel y temporizador preciso
│       ├── engine/           Motores: clicker, reproductor y grabador
│       ├── foreground.rs     Detección del juego en primer plano
│       ├── tray.rs           Icono y menú de la bandeja del sistema
│       ├── hotkeys.rs        Resolución de atajos, modo mantener y captura
│       ├── state.rs          Orquestación, persistencia y eventos
│       ├── commands.rs       Comandos IPC
│       └── models.rs         Modelos compartidos (serde, camelCase)
└── legacy/                   Versión original en Python
```

**Flujo de entrada:** los hooks `WH_KEYBOARD_LL` y `WH_MOUSE_LL` corren en un hilo con su propio bucle de mensajes y solo reenvían eventos por un canal.
Un hilo despachador resuelve los atajos y alimenta al grabador. Los eventos inyectados por software se ignoran para evitar bucles de realimentación.

**Motores:** cada motor corre en su propio hilo con un token de cancelación. La telemetría se emite a 10 Hz desde un hilo aparte para no afectar a la cadencia.

**Persistencia:** archivos JSON con escritura atómica en `%APPDATA%\com.bothriechis.viper\`. Si un archivo está corrupto se renombra a `.bak` y se usan los valores por defecto.

**Robustez:** instancia única (una segunda ejecución enfoca la ventana existente en vez de duplicar los hooks), logs a archivo vía `tauri-plugin-log`, y al cerrar la ventana se detienen todos los motores.

## Desarrollo

### Requisitos

- Windows 10 1803 o posterior (o Windows 11)
- [Node.js](https://nodejs.org) 20 o superior
- [Rust](https://rustup.rs) estable (toolchain MSVC) y Visual Studio Build Tools
- WebView2 Runtime (incluido en Windows 11)

### Comandos

```bash
npm install          # dependencias del frontend
npm run app:dev      # app en modo desarrollo con recarga en caliente
npm run app:build    # instaladores .msi y .exe (NSIS) en src-tauri/target/release/bundle

npm run typecheck    # comprobación de tipos del frontend
npm run lint         # ESLint (flat config, TypeScript + React)
npm run format       # Prettier
npm test             # tests del frontend (Vitest)
npm run test:rust    # tests unitarios del backend
npm run bench        # benchmark de precisión del temporizador
```

La CI de GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) ejecuta tipos, lint, tests de front y back, clippy con `-D warnings` y empaqueta los instaladores.

### Publicar una versión

```bash
npm run release              # 1.0.1 → 1.0.2 (también: minor, major o una versión exacta)
npm run release -- --dry-run # muestra qué haría sin tocar nada
npm run app:install          # compila e instala la versión actual en esta PC
```

`release` actualiza la versión en `package.json`, `package-lock.json`, `tauri.conf.json`, `Cargo.toml` y `Cargo.lock`, hace commit, crea la etiqueta `vX.Y.Z` y la sube.
La etiqueta dispara [`release.yml`](.github/workflows/release.yml), que pasa los tests, compila y firma los instaladores y los publica en [Releases](https://github.com/miguelacaceresrios/viper/releases) junto con `latest.json`.

### Actualizaciones automáticas

Viper busca una versión nueva al abrirse y cada 6 horas. Si la encuentra, muestra un aviso en la barra lateral y en **Ajustes → Actualizaciones**; al aceptar, detiene los motores, descarga el instalador, comprueba su firma e instala y reinicia la app.

Las actualizaciones se firman con una clave privada que no está en el repositorio. GitHub Actions la lee del secreto `TAURI_SIGNING_PRIVATE_KEY`, y en local `npm run app:install` la busca en `~/.tauri/viper.key`.

## Juego limpio

Viper simula entrada de teclado y ratón a nivel de sistema. En juegos online competitivos o con anticheat, los autoclickers y las macros pueden infringir los términos de servicio.
Úsalo en juegos para un jugador, idle games, servidores propios o donde esté permitido.
