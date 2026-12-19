# Melodeck

专为 Steam Deck 游戏模式打造的轻量掌机音乐播放器插件（基于 Decky Loader），开箱即支持本地曲库、Audius 国际音乐、Radio Browser 全球电台、LRCLIB 自动同步歌词以及 QQ 音乐 / 网易云音乐。

## 功能

- **独立本地音乐模式（免登录即听）**：支持 Steam Deck 本机、microSD/TF 卡以及已挂载 NAS 目录，支持 **MP3 / FLAC / WAV / M4A / MP4 / AAC / Ogg Vorbis (`.ogg`/`.oga`)**，自动读取标签、时长、内嵌大封面（最高 15 MB）及同目录封面与 `.lrc` 歌词，支持按歌曲/专辑/歌手浏览与快速筛选。
- **Audius 国际开放音乐（免登录即听）**：热门歌单、单曲趋势、10 大流派榜单、潮流/Lo-Fi 无限电台与全局搜索。
- **Radio Browser 全球网络电台（免登录即听）**：4 万+ 全球合法直播电台（Lo-Fi、Synthwave、Game OST、Anime、Jazz 等精选主题包与地区榜），自动过滤为 Steam Deck 兼容的 MP3/AAC/OGG/FLAC 流。
- **LRCLIB 全球同步歌词自动匹配**：无需 Key，自动为 Audius 单曲、无本地 `.lrc` 的本地曲目及缺少歌词的在线曲目匹配同步歌词，直通纯歌词模式、双行模式与游戏中双行悬浮歌词。
- **QQ 音乐与网易云音乐**：扫码登录、推荐/发现、电台/私人 FM、榜单、搜索、我的歌单、热评与逐字歌词。
- **4 套掌机风格 & OLED 防烧屏**：支持 Material You 深色、OLED 纯黑极简（自带像素微移）、复古黑胶暖调、霓虹电竞掌机，以及 QAM 迷你播放控制卡和游戏中双行悬浮歌词。
- **12 种语言实时切换**：支持跟随 SteamOS 系统语言，或直接在设置中实时切换 `简体中文 / 繁體中文 / English / 日本語 / 한국어 / Русский / Deutsch / Français / Español / Português (Brasil) / Polski / Italiano`。

NAS 必须先挂载到 SteamOS 可访问的目录（如在桌面模式 Konsole 执行）：

```sh
mkdir -p /home/deck/NAS
# SMB（群晖 / 飞牛 / 极空间 / Windows 共享）
sudo mount -t cifs //192.168.1.x/Music /home/deck/NAS -o username=账号,password=密码,uid=1000,gid=1000,iocharset=utf8,vers=3.0,nofail,_netdev
# NFS 共享
sudo mount -t nfs 192.168.1.x:/volume1/Music /home/deck/NAS -o ro,nolock,nofail,_netdev
```

加密音乐缓存（`.qmc*`、`.mflac`、`.ncm`）需先转换为标准 MP3/FLAC 后才能播放。Spotify、Apple Music、Deezer、SoundCloud 和 YouTube 尚未移植。

## 构建

Rust player/provider 需在 Linux 环境使用仓库固定的 Decky Holo Rust 工具链构建：

```sh
bash scripts/build-rust.sh -p player -p provider
python3 scripts/check-binaries.py target/release/player target/release/provider
DECKY_BUILD_SUDO=0 bash scripts/decky-build.sh --build-as-root
bash scripts/full-package.sh
```

独立安装包输出为 `Melodeck.full.zip`。`out/` 中 Decky CLI 的 ZIP 是中间包，不包含本地 player/provider 二进制。

推送到 `main` 分支后，GitHub Actions 会自动编译 Rust 服务并打包 `Melodeck.full.zip`（可在仓库 **Actions** 页面 Artifacts 中下载）；推送 `v*` 标签（如 `v0.1.0`）时会自动创建 Release 并附加 `Melodeck.full.zip`。
