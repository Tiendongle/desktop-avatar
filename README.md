# Desktop Avatar — Little Grove

A cross-platform transparent desktop companion built with **Electron** and **PixiJS v8**. **Fern** strolls along the top of your Windows Taskbar or macOS Dock across a normal-mapped riverbank, arched wooden bridge, glowing lantern, and a four-season mossy cottage.

---

## Getting Started

### Prerequisites

- **Node.js** (v18+ or v20+) and **npm**
- **Screen-space reservation helpers** (compiled automatically during build):
  - **Windows**: Built-in `.NET Framework 4.x` (`csc.exe`, included with Windows) compiles `dist/win-appbar-helper.exe`.
  - **macOS**: Xcode Command Line Tools (`swiftc`) compiles `dist/mac-window-guard`. To use **Reserve screen space** on macOS, grant Accessibility permission to the app in **System Settings → Privacy & Security → Accessibility**.

### Install & Run

```bash
npm install
npm start
```

### Development Scripts

| Command | Description |
| :--- | :--- |
| `npm start` | Build all bundles and launch Desktop Avatar |
| `npm run build` | Compile main/preload/renderer bundles, UI assets, and native screen-reserve helper into `dist/` |
| `npm run typecheck` | Run TypeScript type checking (`tsc --noEmit`) |
| `npm run dist:win` | Build and package Windows NSIS installer and portable executable into `release/` |
| `npm run dist:mac` | Build and package macOS DMG and ZIP archives into `release/` |

> **Tip:** Transparent areas of the overlay pass mouse clicks straight through to the desktop and apps underneath.

---

## Interacting with Little Grove

| Target | Action | Result |
| :--- | :--- | :--- |
| **Fern** | Left-click | Make Fern hop |
| **Fern** | Click & drag | Pick Fern up and drop her along the riverbank or bridge |
| **Fern / Scene** | Right-click | Open the quick context menu |
| **The Cottage** | Right-click | Open the **Little Grove Settings** popover above the cottage |
| **Lantern** | Left-click | Send Fern to pick up and carry the lantern (left-click again to set it down) |
| **Riverbank / Bridge** | Left-click *(when enabled)* | Walk Fern to the clicked spot (**Click ground to walk**) |
| **Tray / Menu Bar Icon** | Left-click / Right-click | Left-click opens **Little Grove Settings**; right-click opens the full menu (`Settings…` on macOS/Windows) |

---

## Settings Reference

Open **Little Grove Settings** at any time by **right-clicking the cottage** or clicking the tray icon (or selecting **Settings…** from the context menu). Settings are saved automatically to `avatar-settings.json` in your OS user-data directory.

### Header Actions

- **Pause / Resume**: Pause or resume Fern's walking and scene time.
- **Done** / **Close (`×` or `Esc`)**: Close the settings popover.
- **Quit**: Exit Desktop Avatar cleanly and release any reserved screen space.

### Fern

- **Size**: Choose **Tiny** (`72 px`), **Compact** (`96 px`, default), **Medium** (`128 px`), or **Large** (`168 px`).
- **Click ground to walk**: Allow left-clicking anywhere along the walkable riverbank or bridge to direct Fern there.

### River & light

- **Show river crossing**: Toggle the riverbank, bridge, lantern, and cottage environment around Fern.
- **Animated water**: Enable or disable the animated GPU river ripples and reflections.
- **Lighting presets (`Off`, `Day`, `Dusk`, `Night`)**: Switch static time-of-day mood and dynamic normal-map relief lighting. Selecting a preset turns off the automatic cycle.
- **Light follows mouse**: Dynamically angle sunlight/moonlight relief from your cursor position.
- **Lantern light**: Enable warm lantern glow and gentle flame flicker.
- **Day & night cycle**: Continuously and gently crossfade through **Day → Golden Hour → Dusk → Blue Hour → Night → Pre-Dawn → Dawn → Morning**.
  - **Follow local time**: Automatically match the scene lighting and twilight phases to your computer's local clock.
  - **Transition time**: Choose how long each stage transition takes (`1 min` to `1.5 hr`, default `10 min`, yielding a 40-minute full day/night loop).

### The cottage

- **Show cottage**: Show or hide the riverside cottage (with a smooth fade).
- **Chimney smoke**: Toggle rising chimney smoke above the cottage.
- **Season**: Switch between **Spring**, **Summer** *(default)*, **Autumn**, and **Winter**.

### Desktop

Expand the **Desktop** chevron (`^`) for additional window and display controls:

- **Reserve screen space**: Shrinks the usable work area along the bottom of the selected display so maximized and snapped windows stop above Little Grove instead of going underneath it (uses a Windows AppBar on Windows and an Accessibility window guard on macOS).
- **Reserved height**: Adjust the reserved strip height with the acorn slider (`40 px` up to the display maximum), or click **Auto** to fit the active river strip height automatically. A dashed guide line previews the boundary live across the screen while dragging.
- **Monitor** *(multi-monitor setups)*: Choose which display hosts Little Grove.
- **Always on top**: Keep Little Grove floating above normal desktop windows.
- **Hide in fullscreen apps**: Automatically hide the overlay while a fullscreen app (games, videos, presentations) is active.
- **Fade overflow on hover** *(default: on)*: When **Reserve screen space** is enabled, parts of trees, smoke, or cottage roofs that extend above the reserved height line smoothly fade translucent near the cursor and allow clicks to pass straight through to windows behind them.
- **Debug IK & terrain**: Visualize Fern's inverse-kinematics foot targets and walkable terrain spline.
