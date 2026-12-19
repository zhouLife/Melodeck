# Melodeck

A lightweight handheld-first music player plugin for Steam Deck Gaming Mode (Decky Loader), featuring zero-login Local Music, Audius, Radio Browser live radio, LRCLIB automatic synced lyrics, and QQ Music / NetEase Cloud Music.

## Features

- **Standalone Local Music (No login required)**: Play audio from Steam Deck internal storage, microSD cards, and NAS shares mounted in SteamOS. Automatically reads MP3/FLAC/M4A/OGG/WAV tags, duration, embedded/folder cover art, and sibling `.lrc` lyrics, with song/album/artist browsing and quick filtering.
- **Audius Open Music (No login required)**: Trending playlists, weekly tracks, 10 genre charts, endless Trending/Lo-Fi radio streams, and full search for songs, playlists, and artists.
- **Radio Browser Global Live Radio (No login required)**: 40k+ live internet radio stations across curated genre packs (Lo-Fi, Synthwave, Game OST, Anime, Jazz, etc.) and regional charts, automatically filtered to Steam Deck-compatible MP3/AAC/OGG/FLAC streams.
- **LRCLIB Automatic Synced Lyrics**: Zero-key global synced lyrics matching for Audius tracks, local tracks without `.lrc` files, and online tracks missing native lyrics.
- **QQ Music & NetEase Cloud Music**: QR login, recommendations/discover, Smart Radio/Personal FM, charts, search, playlists, comments, and word-by-word lyrics.
- **4 Handheld Themes & OLED Burn-In Protection**: Material You Dark, OLED True Black (with 180s pixel-shift orbit), Warm Vinyl (rotating record disc), and Cyber Handheld, plus a QAM mini player and click-through In-Game 2-Line Floating Lyrics.
- **Live 12-Language UI**: Automatically follows SteamOS language or switches live in Settings across Simplified Chinese, Traditional Chinese, English, Japanese, Korean, Russian, German, French, Spanish, Brazilian Portuguese, Polish, and Italian.

Mount NAS shares in SteamOS before adding their paths. Spotify, Apple Music, Deezer, SoundCloud, and YouTube have not been ported yet.

## Build

Build the Rust player/provider in Linux with the pinned Decky Holo Rust toolchain:

```sh
bash scripts/build-rust.sh -p player -p provider
python3 scripts/check-binaries.py target/release/player target/release/provider
DECKY_BUILD_SUDO=0 bash scripts/decky-build.sh --build-as-root
bash scripts/full-package.sh
```

The self-contained installer is `Melodeck.full.zip`. The Decky CLI archive under `out/` is an intermediate package without the bundled player/provider binaries.

Every push to `main` automatically triggers GitHub Actions to compile the Rust services and package `Melodeck.full.zip` (downloadable from the **Actions** workflow artifacts). Pushing a `v*` tag (e.g. `v0.1.0`) automatically publishes `Melodeck.full.zip` as a GitHub Release asset.
