# Halo

A glow around the edges of your screen, coloured by the album art of what you're playing and pulsing with the beat. It also has a full-screen lyrics mode.

Built with Electron for Windows.

## Features

- **Edge glow** on every display. Modes:
  - **Flow**: soft moving colour
  - **Sync**: waves on the beat
  - **Strip**: a smooth liquid band on a rounded track
  - **Idle** and **Still**
- **Beat detection** from your system audio (loopback), so it works with any player.
- **Player window**: now playing, plus lyrics shown as chat bubbles.
- **Lyrics screen** (`Ctrl+Alt+L`):
  - Background: the blurred cover, or the song's muted 30-second preview video.
  - Layouts: stack, side, cover or lyrics only.
  - Styles: lens, scroll, karaoke, pop, type, chat and stars.
  - Fonts: 10 Windows fonts to choose from.
  - Timing: line times come from [LRCLIB](https://lrclib.net). Word timing is estimated, with a small delay added for Bluetooth headphones.
- **Sharp covers**: 1200 px album art from the iTunes Search API, checked against the track before use.
- **Hide when busy**: show the glow only when no app is in front.
- Tray menu and an option to start with Windows.

## Requirements

- Windows 10 or 11
- [Node.js](https://nodejs.org) 18 or newer
- PowerShell. It ships with Windows and is used to read what's playing.

## Getting started

```bash
git clone https://github.com/Mocha-pac/Halo.git
cd Halo
npm install
npm start
```

Play music in any app that shows up in the Windows media controls, such as Spotify, a browser or Apple Music. Halo picks it up on its own.

Settings and caches are stored in `%APPDATA%\halo`.

## Project layout

| File | What it does |
| --- | --- |
| `main.js` | Edge windows per display, tray, settings, lyrics, cover and video lookups |
| `edge.html`, `edge.js` | The glow and its modes |
| `audio.html`, `audio.js` | System-audio beat detection |
| `player.*` | Now-playing window, lyrics bubbles, settings |
| `lyrics.*` | Full-screen lyrics screen |
| `media.ps1` | Reads Windows media info: track, cover, shuffle and repeat, audio output |
| `preload.js` | Allow-listed IPC bridge |

## Credits

Lyrics come from [LRCLIB](https://lrclib.net). Covers and preview videos come from the iTunes Search API.

## Contributors

- [Muhammed Aksam](https://github.com/Mocha-pac): developer
- [Stelvin Pinto](https://github.com/StElViN-bot): design assets, feature ideas and UI feedback

## License

ISC
