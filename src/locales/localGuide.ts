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
  nasBtn: string;
  nasHideBtn: string;
  nasSavedTitle: string;
  nasProtocolWebdav: string;
  nasProtocolSmb: string;
  nasAddrLabel: string;
  nasAddrPlaceholderWebdav: string;
  nasAddrPlaceholderSmb: string;
  nasUserLabel: string;
  nasPassLabel: string;
  nasTestBtn: string;
  nasTesting: string;
  nasConnected: (ms: number) => string;
  nasUpLevel: string;
  nasAddThisFolder: (audioCount: number) => string;
  nasNoSubdirs: string;
  nasErrAuth: string;
  nasErrConnect: string;
  nasErrTimeout: string;
  nasErrNotFound: string;
  nasErrInvalidUrl: string;
  nasErrSmbUnavailable: string;
  nasTipWebdav: string;
  nasRemoveServer: string;
};

const ZH_GUIDE: LocalGuideCopy = {
  buttonLabel: "格式说明",
  hideLabel: "收起说明",
  formatsTitle: "支持的本地音频格式",
  formatsBody: "MP3 (.mp3) · FLAC (.flac) · WAV (.wav) · M4A / AAC (.m4a / .aac) · Ogg Vorbis (.ogg / .oga)",
  encryptedHint: "注意：QQ 音乐 (.qmc* / .mflac) 与网易云 (.ncm) 为加密缓存文件，需先转为标准 MP3/FLAC 后才能播放。",
  lyricsCoverHint: "自动读取内嵌封面（最高 15 MB）及同目录同名图片；缺失时自动联网补全专辑封面与歌词（支持同名 .lrc / LRCLIB / 网易云歌词）。",
  nasTitle: "Steam Deck 连接 NAS 方式（推荐直接用「连接 NAS」）",
  nasSteps: [
    "1. 推荐直接点击上方「连接 NAS」，支持 WebDAV（群晖 :5005 / 飞牛 / 极空间 / QNAP / Alist :5244/dav）或 SMB 共享，免切桌面模式直接测速、浏览目录并串流播放。",
    "2. 若需系统级挂载（NFS / CIFS），可在桌面模式 Konsole 执行：",
    "sudo mount -t cifs //192.168.1.x/Music /home/deck/NAS -o username=账号,password=密码,uid=1000,gid=1000,iocharset=utf8,vers=3.0,nofail,_netdev",
    "3. 回到游戏模式点击「内部驱动器」选择 /home/deck/NAS 后扫描。",
  ],
  internalDriveLabel: "内部驱动器",
  tfCardLabel: "TF / microSD 卡",
  tfCardMissing: "未检测到 TF 卡 · 点击浏览",
  storageFreeOf: (free, total) => `${total} 中共有 ${free} 可用`,
  nasBtn: "连接 NAS",
  nasHideBtn: "收起 NAS",
  nasSavedTitle: "已保存的 NAS",
  nasProtocolWebdav: "WebDAV（推荐）",
  nasProtocolSmb: "SMB / Windows 共享",
  nasAddrLabel: "NAS 地址",
  nasAddrPlaceholderWebdav: "http://192.168.1.10:5005 或 :5244/dav",
  nasAddrPlaceholderSmb: "//192.168.1.10/Music",
  nasUserLabel: "账号",
  nasPassLabel: "密码",
  nasTestBtn: "测试连接并读取目录",
  nasTesting: "正在连接…",
  nasConnected: (ms) => `连接成功 (${ms} ms)`,
  nasUpLevel: "上一级",
  nasAddThisFolder: (n) => (n > 0 ? `添加此目录并扫描（当前 ${n} 首）` : "添加此目录并扫描（含子目录）"),
  nasNoSubdirs: "此目录下没有子文件夹",
  nasErrAuth: "账号或密码错误，请检查 NAS 权限",
  nasErrConnect: "无法连接到 NAS 地址，请确认同一局域网及端口已开启",
  nasErrTimeout: "连接超时，请检查 IP、端口或防火墙设置",
  nasErrNotFound: "找不到该共享或目录路径",
  nasErrInvalidUrl: "请输入有效的地址，如 http://192.168.1.10:5005 或 //192.168.1.10/Music",
  nasErrSmbUnavailable: "当前系统未安装 smbclient，请在 NAS 中开启 WebDAV（群晖/飞牛/极空间/Alist 均原生支持）",
  nasTipWebdav: "群晖/飞牛/极空间/威联通/Alist 开启 WebDAV 后直接填入 IP:端口 即可，无需切桌面或输 sudo 命令。",
  nasRemoveServer: "删除此 NAS",
};

const ZH_TW_GUIDE: LocalGuideCopy = {
  buttonLabel: "格式說明",
  hideLabel: "收起說明",
  formatsTitle: "支援的本機音訊格式",
  formatsBody: "MP3 (.mp3) · FLAC (.flac) · WAV (.wav) · M4A / AAC (.m4a / .aac) · Ogg Vorbis (.ogg / .oga)",
  encryptedHint: "注意：QQ 音樂 (.qmc* / .mflac) 與網易雲 (.ncm) 為加密快取檔，需先轉為標準 MP3/FLAC 才能播放。",
  lyricsCoverHint: "自動讀取內嵌封面（最高 15 MB）及同目錄同名圖片；缺失時自動線上下載專輯封面與歌詞。",
  nasTitle: "Steam Deck 連接 NAS 方式",
  nasSteps: [
    "1. 推薦直接點擊上方「連接 NAS」，支援 WebDAV（Synology / 飛牛 / 極空間 / QNAP / Alist）或 SMB 共享，免切桌面模式即可測試連線、瀏覽目錄並串流播放。",
    "2. 若需系統級掛載（NFS / CIFS），可在桌面模式 Konsole 執行：",
    "sudo mount -t cifs //192.168.1.x/Music /home/deck/NAS -o username=帳號,password=密碼,uid=1000,gid=1000,iocharset=utf8,vers=3.0,nofail,_netdev",
    "3. 回到遊戲模式點擊「內部磁碟機」選擇 /home/deck/NAS 後掃描。",
  ],
  internalDriveLabel: "內部磁碟機",
  tfCardLabel: "TF / microSD 卡",
  tfCardMissing: "未偵測到 TF 卡 · 點擊瀏覽",
  storageFreeOf: (free, total) => `${total} 中共有 ${free} 可用`,
  nasBtn: "連接 NAS",
  nasHideBtn: "收起 NAS",
  nasSavedTitle: "已儲存的 NAS",
  nasProtocolWebdav: "WebDAV（推薦）",
  nasProtocolSmb: "SMB / Windows 共享",
  nasAddrLabel: "NAS 位址",
  nasAddrPlaceholderWebdav: "http://192.168.1.10:5005 或 :5244/dav",
  nasAddrPlaceholderSmb: "//192.168.1.10/Music",
  nasUserLabel: "帳號",
  nasPassLabel: "密碼",
  nasTestBtn: "測試連線並讀取目錄",
  nasTesting: "連線中…",
  nasConnected: (ms) => `連線成功 (${ms} ms)`,
  nasUpLevel: "上一層",
  nasAddThisFolder: (n) => (n > 0 ? `加入此目錄並掃描（目前 ${n} 首）` : "加入此目錄並掃描（含子目錄）"),
  nasNoSubdirs: "此目錄下沒有子資料夾",
  nasErrAuth: "帳號或密碼錯誤，請檢查 NAS 權限",
  nasErrConnect: "無法連接至 NAS，請確認區域網路與連接埠",
  nasErrTimeout: "連線逾時，請檢查 IP、連接埠或防火牆",
  nasErrNotFound: "找不到該共享或目錄路徑",
  nasErrInvalidUrl: "請輸入有效的位址，如 http://192.168.1.10:5005",
  nasErrSmbUnavailable: "系統未安裝 smbclient，請在 NAS 開啟 WebDAV 連線",
  nasTipWebdav: "Synology/飛牛/極空間/QNAP/Alist 開啟 WebDAV 後直接填入 IP:埠號 即可，無需 sudo 掛載。",
  nasRemoveServer: "移除此 NAS",
};

const JA_GUIDE: LocalGuideCopy = {
  buttonLabel: "対応形式",
  hideLabel: "閉じる",
  formatsTitle: "対応ローカル音声形式",
  formatsBody: "MP3 (.mp3) · FLAC (.flac) · WAV (.wav) · M4A / AAC (.m4a / .aac) · Ogg Vorbis (.ogg / .oga)",
  encryptedHint: "注：QQ (.qmc* / .mflac) や NetEase (.ncm) の暗号化キャッシュは標準の MP3/FLAC へ変換が必要です。",
  lyricsCoverHint: "埋め込みアートワーク（最大 15 MB）や同名画像を自動読込し、未設定の場合はオンラインでジャケットと歌詞を自動補完します。",
  nasTitle: "Steam Deck で NAS に接続する方法",
  nasSteps: [
    "1. 上部の「NAS 接続」から WebDAV（Synology / QNAP / Alist など）または SMB に直接接続して、ゲームモードのままテスト・フォルダ選択・再生が可能です。",
    "2. システムマウントを使う場合はデスクトップモードの Konsole で実行：",
    "sudo mount -t cifs //192.168.1.x/Music /home/deck/NAS -o username=USER,password=PASS,uid=1000,gid=1000,iocharset=utf8,vers=3.0,nofail,_netdev",
    "3. ゲームモードで「内部ドライブ」から /home/deck/NAS を選択してスキャンします。",
  ],
  internalDriveLabel: "内部ドライブ",
  tfCardLabel: "microSD / TF カード",
  tfCardMissing: "未検出 · タップして参照",
  storageFreeOf: (free, total) => `${total} 中 ${free} 空き`,
  nasBtn: "NAS 接続",
  nasHideBtn: "NAS を閉じる",
  nasSavedTitle: "保存済み NAS",
  nasProtocolWebdav: "WebDAV（推奨）",
  nasProtocolSmb: "SMB / Windows 共有",
  nasAddrLabel: "NAS アドレス",
  nasAddrPlaceholderWebdav: "http://192.168.1.10:5005 / :5244/dav",
  nasAddrPlaceholderSmb: "//192.168.1.10/Music",
  nasUserLabel: "ユーザー名",
  nasPassLabel: "パスワード",
  nasTestBtn: "接続テスト＆フォルダ読込",
  nasTesting: "接続中…",
  nasConnected: (ms) => `接続成功 (${ms} ms)`,
  nasUpLevel: "上へ",
  nasAddThisFolder: (n) => (n > 0 ? `このフォルダを追加してスキャン (${n} 曲)` : "このフォルダを追加してスキャン"),
  nasNoSubdirs: "サブフォルダがありません",
  nasErrAuth: "ユーザー名またはパスワードが正しくありません",
  nasErrConnect: "NAS に接続できません。LAN 接続とポートを確認してください",
  nasErrTimeout: "接続がタイムアウトしました",
  nasErrNotFound: "共有またはフォルダが見つかりません",
  nasErrInvalidUrl: "有効なアドレスを入力してください（例: http://192.168.1.10:5005）",
  nasErrSmbUnavailable: "smbclient が見つかりません。WebDAV を有効にして接続してください",
  nasTipWebdav: "Synology / QNAP / Alist の WebDAV を有効にすれば、IP:ポートだけで即ストリーミング再生できます。",
  nasRemoveServer: "NAS を削除",
};

const EN_GUIDE: LocalGuideCopy = {
  buttonLabel: "Formats",
  hideLabel: "Hide",
  formatsTitle: "Supported Local Audio Formats",
  formatsBody: "MP3 (.mp3) · FLAC (.flac) · WAV (.wav) · M4A / AAC (.m4a / .aac) · Ogg Vorbis (.ogg / .oga)",
  encryptedHint: "Note: Encrypted app caches (.qmc*, .mflac, .ncm) must be converted to standard MP3/FLAC before playback.",
  lyricsCoverHint: "Reads embedded artwork (up to 15 MB) & sibling images, and auto-fetches missing album covers & synced lyrics online.",
  nasTitle: "Connecting a NAS on Steam Deck",
  nasSteps: [
    "1. Click \"Connect NAS\" above for zero-sudo WebDAV (Synology, QNAP, fnOS, ZSpace, Alist) or SMB browsing & streaming right inside Game Mode.",
    "2. For OS-level mounts (NFS / CIFS), run in Desktop Mode Konsole:",
    "sudo mount -t cifs //192.168.1.x/Music /home/deck/NAS -o username=USER,password=PASS,uid=1000,gid=1000,iocharset=utf8,vers=3.0,nofail,_netdev",
    "3. Return to Game Mode, pick /home/deck/NAS from Internal Drive, and scan.",
  ],
  internalDriveLabel: "Internal Drive",
  tfCardLabel: "microSD / TF Card",
  tfCardMissing: "Not detected · Tap to browse",
  storageFreeOf: (free, total) => `${free} free of ${total}`,
  nasBtn: "Connect NAS",
  nasHideBtn: "Close NAS",
  nasSavedTitle: "Saved NAS",
  nasProtocolWebdav: "WebDAV (Recommended)",
  nasProtocolSmb: "SMB / Windows Share",
  nasAddrLabel: "NAS Address",
  nasAddrPlaceholderWebdav: "http://192.168.1.10:5005 or :5244/dav",
  nasAddrPlaceholderSmb: "//192.168.1.10/Music",
  nasUserLabel: "Username",
  nasPassLabel: "Password",
  nasTestBtn: "Test & Browse Folders",
  nasTesting: "Connecting…",
  nasConnected: (ms) => `Connected (${ms} ms)`,
  nasUpLevel: "Up",
  nasAddThisFolder: (n) => (n > 0 ? `Add & Scan Folder (${n} tracks)` : "Add & Scan Folder"),
  nasNoSubdirs: "No subfolders in this directory",
  nasErrAuth: "Authentication failed — check username and password",
  nasErrConnect: "Could not reach NAS — check LAN address and port",
  nasErrTimeout: "Connection timed out — verify IP, port, or firewall",
  nasErrNotFound: "Share or folder path not found",
  nasErrInvalidUrl: "Enter a valid address, e.g. http://192.168.1.10:5005 or //192.168.1.10/Music",
  nasErrSmbUnavailable: "smbclient is not installed on this OS — enable WebDAV on your NAS for direct streaming",
  nasTipWebdav: "Enable WebDAV on Synology / QNAP / Alist / Unraid / Nextcloud to browse & stream without sudo mount.",
  nasRemoveServer: "Remove NAS",
};

export function getLocalGuide(lang: Lang): LocalGuideCopy {
  if (lang === "zh") return ZH_GUIDE;
  if (lang === "zh-TW") return ZH_TW_GUIDE;
  if (lang === "ja") return JA_GUIDE;
  return EN_GUIDE;
}

export function overlayPosLabel(
  pos: "top" | "bottom" | "top-left" | "top-right" | "bottom-left" | "bottom-right" | "custom",
  lang: Lang
): string {
  const table: Record<string, Record<string, string>> = {
    zh: {
      top: "顶部居中",
      bottom: "底部居中",
      "top-left": "左上角",
      "top-right": "右上角",
      "bottom-left": "左下角",
      "bottom-right": "右下角",
      custom: "自定义位置（触摸拖动）",
    },
    "zh-TW": {
      top: "頂部置中",
      bottom: "底部置中",
      "top-left": "左上角",
      "top-right": "右上角",
      "bottom-left": "左下角",
      "bottom-right": "右下角",
      custom: "自訂位置（觸控拖曳）",
    },
    ja: {
      top: "上部中央",
      bottom: "下部中央",
      "top-left": "左上",
      "top-right": "右上",
      "bottom-left": "左下",
      "bottom-right": "右下",
      custom: "カスタム（タッチで移動）",
    },
    en: {
      top: "Top Center",
      bottom: "Bottom Center",
      "top-left": "Top Left",
      "top-right": "Top Right",
      "bottom-left": "Bottom Left",
      "bottom-right": "Bottom Right",
      custom: "Custom (Touch Drag)",
    },
  };
  const d = table[lang] || table.en;
  return d[pos] || table.en[pos] || pos;
}
