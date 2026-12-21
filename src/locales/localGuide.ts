// Concise localized help text for supported local audio formats & SteamOS NAS mounting.

import { Lang } from "../i18n";

export type LocalGuideCopy = {
  buttonLabel: string;
  hideLabel: string;
  formatsTitle: string;
  formatsBody: string;
  encryptedHint: string;
  lyricsCoverHint: string;
  nasTitle: string;
  nasSteps: string[];
  internalDriveLabel: string;
  tfCardLabel: string;
  tfCardMissing: string;
  storageFreeOf: (free: string, total: string) => string;
};

const ZH_GUIDE: LocalGuideCopy = {
  buttonLabel: "格式与 NAS 说明",
  hideLabel: "收起说明",
  formatsTitle: "支持的本地音频格式",
  formatsBody: "MP3 (.mp3) · FLAC (.flac) · WAV (.wav) · M4A / MP4 / AAC (.m4a / .mp4 / .aac) · Ogg Vorbis (.ogg / .oga)",
  encryptedHint: "注意：QQ 音乐 (.qmc* / .mflac) 与网易云 (.ncm) 为加密缓存文件，需先转为标准 MP3/FLAC 后才能播放。",
  lyricsCoverHint: "自动读取内嵌封面（最高 15 MB）及同目录同名图片、Cover/Folder/Artwork 图片；自动匹配同名 .lrc 歌词或在线补全 LRCLIB 歌词。",
  nasTitle: "Steam Deck 添加 NAS 音乐目录步骤",
  nasSteps: [
    "1. 切到桌面模式 → 打开 Konsole，创建挂载目录：mkdir -p /home/deck/NAS",
    "2. SMB 共享（群晖 / 飞牛 / 极空间 / Windows）：\nsudo mount -t cifs //192.168.1.x/Music /home/deck/NAS -o username=账号,password=密码,uid=1000,gid=1000,iocharset=utf8,vers=3.0,nofail,_netdev",
    "3. NFS 共享：\nsudo mount -t nfs 192.168.1.x:/volume1/Music /home/deck/NAS -o ro,nolock,nofail,_netdev",
    "4. 回到游戏模式点击「浏览并添加文件夹」，选择 /home/deck/NAS 后点击「扫描音乐」（如需开机自动挂载，可写入 /etc/fstab）。",
  ],
  internalDriveLabel: "内部驱动器",
  tfCardLabel: "TF / microSD 卡",
  tfCardMissing: "未检测到 TF 卡 · 点击浏览",
  storageFreeOf: (free, total) => `${total} 中共有 ${free} 可用`,
};

const ZH_TW_GUIDE: LocalGuideCopy = {
  buttonLabel: "格式與 NAS 說明",
  hideLabel: "收起說明",
  formatsTitle: "支援的本機音訊格式",
  formatsBody: "MP3 (.mp3) · FLAC (.flac) · WAV (.wav) · M4A / MP4 / AAC (.m4a / .mp4 / .aac) · Ogg Vorbis (.ogg / .oga)",
  encryptedHint: "注意：QQ 音樂 (.qmc* / .mflac) 與網易雲 (.ncm) 為加密快取檔，需先轉為標準 MP3/FLAC 才能播放。",
  lyricsCoverHint: "自動讀取內嵌封面（最高 15 MB）及同目錄同名圖片、Cover/Folder/Artwork 圖片；自動匹配同名 .lrc 歌詞或線上下載 LRCLIB 歌詞。",
  nasTitle: "Steam Deck 新增 NAS 音樂目錄步驟",
  nasSteps: [
    "1. 切換到桌面模式 → 開啟 Konsole，建立掛載目錄：mkdir -p /home/deck/NAS",
    "2. SMB 共享（Synology / 飛牛 / Windows）：\nsudo mount -t cifs //192.168.1.x/Music /home/deck/NAS -o username=帳號,password=密碼,uid=1000,gid=1000,iocharset=utf8,vers=3.0,nofail,_netdev",
    "3. NFS 共享：\nsudo mount -t nfs 192.168.1.x:/volume1/Music /home/deck/NAS -o ro,nolock,nofail,_netdev",
    "4. 回到遊戲模式點擊「瀏覽並新增資料夾」，選擇 /home/deck/NAS 後掃描（如需開機自動掛載，可寫入 /etc/fstab）。",
  ],
  internalDriveLabel: "內部磁碟機",
  tfCardLabel: "TF / microSD 卡",
  tfCardMissing: "未偵測到 TF 卡 · 點擊瀏覽",
  storageFreeOf: (free, total) => `${total} 中共有 ${free} 可用`,
};

const JA_GUIDE: LocalGuideCopy = {
  buttonLabel: "対応形式と NAS 設定",
  hideLabel: "説明を閉じる",
  formatsTitle: "対応ローカル音声形式",
  formatsBody: "MP3 (.mp3) · FLAC (.flac) · WAV (.wav) · M4A / MP4 / AAC (.m4a / .mp4 / .aac) · Ogg Vorbis (.ogg / .oga)",
  encryptedHint: "注：QQ (.qmc* / .mflac) や NetEase (.ncm) の暗号化キャッシュは標準の MP3/FLAC へ変換が必要です。",
  lyricsCoverHint: "埋め込みアートワーク（最大 15 MB）、同名画像、Cover/Folder/Artwork フォルダの画像を自動読込。同名 .lrc 歌詞または LRCLIB 自動取得に対応。",
  nasTitle: "Steam Deck で NAS をマウントする手順",
  nasSteps: [
    "1. デスクトップモードで Konsole を開き、マウント先を作成：mkdir -p /home/deck/NAS",
    "2. SMB 共有（Synology / Windows など）：\nsudo mount -t cifs //192.168.1.x/Music /home/deck/NAS -o username=USER,password=PASS,uid=1000,gid=1000,iocharset=utf8,vers=3.0,nofail,_netdev",
    "3. NFS 共有：\nsudo mount -t nfs 192.168.1.x:/volume1/Music /home/deck/NAS -o ro,nolock,nofail,_netdev",
    "4. ゲームモードに戻り「フォルダを参照して追加」から /home/deck/NAS を選択してスキャンします（自動マウントは /etc/fstab に追記）。",
  ],
  internalDriveLabel: "内部ドライブ",
  tfCardLabel: "microSD / TF カード",
  tfCardMissing: "未検出 · タップして参照",
  storageFreeOf: (free, total) => `${total} 中 ${free} 空き`,
};

const EN_GUIDE: LocalGuideCopy = {
  buttonLabel: "Formats & NAS Guide",
  hideLabel: "Hide Guide",
  formatsTitle: "Supported Local Audio Formats",
  formatsBody: "MP3 (.mp3) · FLAC (.flac) · WAV (.wav) · M4A / MP4 / AAC (.m4a / .mp4 / .aac) · Ogg Vorbis (.ogg / .oga)",
  encryptedHint: "Note: Encrypted app caches (.qmc*, .mflac, .ncm) must be converted to standard MP3/FLAC before playback.",
  lyricsCoverHint: "Loads embedded artwork (up to 15 MB), sibling <track>.jpg/.png, Cover/Folder/Artwork images, and sibling .lrc lyrics (with LRCLIB auto-fallback).",
  nasTitle: "How to Mount a NAS Folder on Steam Deck",
  nasSteps: [
    "1. Switch to Desktop Mode → open Konsole and create a mount point: mkdir -p /home/deck/NAS",
    "2. SMB / CIFS share (Synology, Unraid, TrueNAS, Windows):\nsudo mount -t cifs //192.168.1.x/Music /home/deck/NAS -o username=USER,password=PASS,uid=1000,gid=1000,iocharset=utf8,vers=3.0,nofail,_netdev",
    "3. NFS share:\nsudo mount -t nfs 192.168.1.x:/volume1/Music /home/deck/NAS -o ro,nolock,nofail,_netdev",
    "4. Return to Game Mode → click \"Browse and add folder\", select /home/deck/NAS, and scan (add to /etc/fstab for auto-mount on boot).",
  ],
  internalDriveLabel: "Internal Drive",
  tfCardLabel: "microSD / TF Card",
  tfCardMissing: "Not detected · Tap to browse",
  storageFreeOf: (free, total) => `${free} free of ${total}`,
};

export function getLocalGuide(lang: Lang): LocalGuideCopy {
  if (lang === "zh") return ZH_GUIDE;
  if (lang === "zh-TW") return ZH_TW_GUIDE;
  if (lang === "ja") return JA_GUIDE;
  return EN_GUIDE;
}
