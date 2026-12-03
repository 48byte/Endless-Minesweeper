<p align="center">
  <img src="src/assets/logo.png" alt="Endless Minesweeper logo" width="96" />
</p>

<h1 align="center">Endless Minesweeper</h1>

<p align="center">
  An infinite, procedurally generated minesweeper board with no edges.
</p>

Explore as far as you want in any direction. Your first click always clears a safe 3x3 pocket, and the board expands on demand as you pan and dig.

<div align="center">

## Download

Development release: **[v1.2.0-dev2](https://github.com/hexpony/Endless-Minesweeper/releases/tag/v1.2.0-dev2)** · [All releases](https://github.com/hexpony/Endless-Minesweeper/releases)

### Android

<a href="https://github.com/hexpony/Endless-Minesweeper/releases/download/v1.2.0-dev2/endless-minesweeper-v1.2.0-dev2-android-universal.apk"><img src="docs/badges/android.svg" alt="Download Android universal APK" width="190" height="48"></a>

### Windows

<a href="https://github.com/hexpony/Endless-Minesweeper/releases/download/v1.2.0-dev2/endless-minesweeper-v1.2.0-dev2-windows-x64-setup.exe"><img src="docs/badges/windows-x64.svg" alt="Download Windows x64 installer" width="190" height="48"></a>
<a href="https://github.com/hexpony/Endless-Minesweeper/releases/download/v1.2.0-dev2/endless-minesweeper-v1.2.0-dev2-windows-arm64-setup.exe"><img src="docs/badges/windows-arm64.svg" alt="Download Windows ARM64 installer" width="190" height="48"></a>

### Linux

<a href="https://github.com/hexpony/Endless-Minesweeper/releases/download/v1.2.0-dev2/endless-minesweeper-v1.2.0-dev2-linux-x86_64.AppImage"><img src="docs/badges/linux-x64-appimage.svg" alt="Download Linux x64 AppImage" width="190" height="48"></a>
<a href="https://github.com/hexpony/Endless-Minesweeper/releases/download/v1.2.0-dev2/endless-minesweeper-v1.2.0-dev2-linux-x86_64.deb"><img src="docs/badges/linux-x64-deb.svg" alt="Download Linux x64 DEB" width="190" height="48"></a>
<br>
<a href="https://github.com/hexpony/Endless-Minesweeper/releases/download/v1.2.0-dev2/endless-minesweeper-v1.2.0-dev2-linux-arm64.AppImage"><img src="docs/badges/linux-arm64-appimage.svg" alt="Download Linux ARM64 AppImage" width="190" height="48"></a>
<a href="https://github.com/hexpony/Endless-Minesweeper/releases/download/v1.2.0-dev2/endless-minesweeper-v1.2.0-dev2-linux-arm64.deb"><img src="docs/badges/linux-arm64-deb.svg" alt="Download Linux ARM64 DEB" width="190" height="48"></a>

### Web

<a href="https://github.com/hexpony/Endless-Minesweeper/releases/download/v1.2.0-dev2/endless-minesweeper-v1.2.0-dev2-web.zip"><img src="docs/badges/web.svg" alt="Download web static bundle" width="190" height="48"></a>

</div>

## Screenshots

<table>
  <tr>
    <td align="center">
      <img src="docs/screenshots/mobile-menu.png" alt="Start menu on mobile" width="240" />
      <br />
      <sub>Custom difficulty</sub>
    </td>
    <td align="center">
      <img src="docs/screenshots/mobile-gameplay.png" alt="Gameplay on mobile" width="240" />
      <br />
      <sub>Gameplay</sub>
    </td>
    <td align="center">
      <img src="docs/screenshots/mobile-settings.png" alt="Settings on mobile" width="240" />
      <br />
      <sub>Settings</sub>
    </td>
  </tr>
</table>

## Difficulties

| Difficulty | Mine density | Lives | Score multiplier |
| --- | --- | --- | --- |
| Easy | 11% | 5 | 1x |
| Normal | 15% | 3 | 2x |
| Hard | 19% | 2 | 3x |
| Insane | 24% | 1 | 5x |
| Custom | 5–35% | 1–5 | 1x |

Custom difficulty lets you choose the mine density and starting lives. All custom settings share one personal-best category; run history also records the settings used.

## How to play

1. Choose a difficulty and optionally enter a world seed, then select **Play**.
2. Dig tiles to explore the endless board. The first dig and its surrounding 3×3 area are safe; empty areas open automatically.
3. Each number tells you how many mines are in the eight surrounding tiles. Place flags where you suspect mines.
4. Dig a revealed number with the same number of surrounding flags to open its remaining neighbors. Incorrect flags can cause an explosion.
5. Each mine costs one life. The run ends when you run out of lives; clear safe tiles and explore as far as you can to increase your score.

Higher numbered tiles and difficulty multipliers award more points. The minimap shows explored regions and lets you jump to another location.

## Controls

### Touch

- **Tap**: Dig a hidden tile, or chord a revealed number whose surrounding flags match its value.
- **Long-press**: Place or remove a flag (hold duration can be tuned in Settings).
- **Dig / Flag switch**: Toggle one-tap flagging from the bottom bar.
- **Drag and pinch**: Pan across the board and zoom in or out.

### Mouse and keyboard

- **Left click / `Enter`**: Dig a hidden tile or chord a satisfied number.
- **Right click / `F`**: Place or remove a flag.
- **Drag / `W` `A` `S` `D` / Arrow keys**: Pan the camera or move the tile cursor. Hold `Shift` to pan faster.
- **Scroll wheel / `+` `-`**: Zoom in or out.
- **`C`**: Center the camera on the origin.
- **`Esc` / `P`**: Pause or open settings.

### Gamepad

- **D-pad**: Move the tile cursor.
- **`A` / `X`**: Dig or flag the focused tile.

## Features

- **World seeds**: Leave the seed blank for a random board, or enter a custom seed to replay and share the exact same layout.
- **Local history and high scores**: Best scores per difficulty and past run records are saved locally in IndexedDB on your device.
- **Minimap**: Track explored regions and jump back toward active areas.
- **Audio and accessibility**: Separate music and sound effect sliders, high-contrast tile mode, reduced motion toggle, and touch haptics.

## Development

Built with React, TypeScript, Vite, Tailwind CSS, HTML5 Canvas, Web Audio API, and IndexedDB.

```bash
npm install
npm run dev    # start local dev server
npm test       # run core tests
npm run build  # build production bundle into dist/
```

## License

Licensed under the [GNU General Public License v3.0](LICENSE).

<details>
<summary><sub>Credits</sub></summary>

- <sub>Code: LLM-generated with Gemini 4 Hydrogen.</sub>

</details>
