// Reactive multi-language i18n: Auto (SteamOS) + 12 major Steam Deck global languages.
// Persisted in localStorage and updates mounted React trees live without restarting Steam.

import { useEffect, useState } from "react";

import { DE, FR } from "./locales/de_fr";
import { ES, PT_BR } from "./locales/es_pt";
import { KO, RU } from "./locales/ko_ru";
import { IT, PL } from "./locales/pl_it";
import { I18nKey, LocaleDict, ZH } from "./locales/types";

export type { I18nKey };

export type Lang =
  | "zh"
  | "zh-TW"
  | "en"
  | "ja"
  | "ko"
  | "ru"
  | "de"
  | "fr"
  | "es"
  | "pt-BR"
  | "pl"
  | "it";
export type LangPref = "auto" | Lang;

export const LANG_PREFS: LangPref[] = [
  "auto",
  "zh",
  "zh-TW",
  "en",
  "ja",
  "ko",
  "ru",
  "de",
  "fr",
  "es",
  "pt-BR",
  "pl",
  "it",
];

const LANG_KEY = "melodeck-lang";

const STRINGS: Record<Lang, LocaleDict> = {
  zh: ZH,
  "zh-TW": {
    music: "音樂",
    localMusic: "本機音樂",
    localDesc: "本機 / TF 卡 / 已掛載 NAS · 免登入即聽",
    localLibraryTitle: "本機曲庫",
    localFilterPlaceholder: "篩選本機歌曲、歌手或專輯…",
    localFolders: "音樂目錄",
    localAllTracks: "全部歌曲",
    localAlbums: "專輯",
    localArtists: "歌手",
    localUnknownArtist: "未知歌手",
    localUnknownAlbum: "未知專輯",
    localNoMatch: "沒有符合的本機歌曲",
    localTrackCount: "首曲目",
    localPathHint: "選擇 Steam Deck 本機、TF 卡或已掛載 NAS 中的音樂目錄，自動解析標籤與內嵌封面。",
    qqDesc: "掃碼同步歌單、智慧電台與綠鑽音質",
    ncmDesc: "掃碼同步每日推薦、私人FM與熱評",
    audius: "Audius 音樂",
    audiusDesc: "免登入 · 海外電音 / Lo-Fi / 獨立音樂熱榜 + 自動歌詞",
    radio: "全球電台",
    radioDesc: "免登入 · 4萬+ 全球直播電台（Lo-Fi / 合成波 / 遊戲）",
    audiusTrendingRadio: "潮流無限電台",
    audiusTrendingDesc: "全網熱門獨立與電子單曲連播",
    audiusLofiRadio: "Lo-Fi 專注電台",
    audiusLofiDesc: "適合掌機遊玩與深夜放鬆",
    radioStations: "電台廣場",
    radioGenrePacks: "精選主題電台",
    radioTopGlobal: "全球高讚直播台",
    radioRegionCharts: "地區與熱門電台榜",
    searchRadioPlaceholder: "搜尋全球電台名稱或曲風（如 lofi、synthwave、jazz）…",
    liveBadge: "直播中",
    sourcePickerHint: "選擇音樂來源開始在掌機上聆聽",
    qamMiniPlaying: "正在播放",
    qamMiniPaused: "已暫停",
    volume: "音量",
    clearFilter: "清除篩選",
    backToAll: "返回全部",
    appearanceAndLang: "外觀與語言",
    language: "介面語言",
    langAuto: "跟隨系統 (SteamOS)",
    versionLabel: "版本",
    uiStyle: "介面風格",
    uiStyleDesc: "即時切換掌機外觀，專為 Steam Deck 螢幕與 OLED 優化",
    style_material: "Material You 深色",
    style_oled: "OLED 純黑極簡",
    style_vinyl: "復古黑膠暖調",
    style_cyber: "霓虹電競掌機",
    lyricsOnly: "純歌詞",
    dualLineMode: "雙行模式",
    standardMode: "標準檢視",
    exitLyricsOnly: "離開純歌詞",
    oledProtectHint: "OLED 防烙印微移已開啟",
    gameLyricsTitle: "遊戲中雙行歌詞",
    gameLyricsToggle: "開啟遊戲懸浮雙行歌詞",
    gameLyricsDesc: "預設永遠置頂顯示於遊戲最前層，按住歌詞浮層可觸控拖曳至螢幕任意位置，內建 OLED 防烙印像素微移",
    gameLyricsPos: "浮層位置",
    posTop: "螢幕頂部",
    posBottom: "螢幕底部",
    addFolder: "瀏覽並新增資料夾",
    removeFolder: "移除目錄",
    localEnabled: "已啟用",
    localFolderEnabled: "資料夾已啟用",
    localFolderExists: "該目錄已新增。",
    localFolderLimit: "最多可新增 32 個目錄。",
    scanMusic: "掃描音樂",
    localScanPrompt: "新增一個或多個目錄後掃描。",
    localEmpty: "找不到支援的音訊檔案。",
    localScanError: "掃描失敗，請檢查目錄路徑及存取權限。",
    qq: "QQ音樂",
    ncm: "網易雲音樂",
    openPlayer: "開啟播放器",
    login: "掃碼登入",
    loginQr: "請用手機 App 掃碼",
    loginWaiting: "等待掃碼…",
    loginScanned: "已掃碼，請在手機確認",
    loginDone: "登入成功",
    loginTimeout: "QR Code 已過期，請重試",
    loginRefuse: "已取消授權",
    loginError: "登入失敗，請重試",
    searchPlaceholder: "搜尋歌曲",
    search: "搜尋",
    noResults: "無結果",
    playPause: "播放/暫停",
    nextTrack: "下一首",
    nowPlaying: "正在播放",
    nothingPlaying: "暫無播放",
    noLyric: "暫無歌詞",
    recommend: "推薦",
    discover: "探索",
    dailyRec: "每日推薦",
    dailyDesc: "根據你的品味產生 30 首",
    errNotLoggedIn: "需要登入，請在快捷選單掃碼登入",
    smartRadio: "智慧電台",
    guessYouLike: "猜你喜歡",
    guessDesc: "根據聽歌品味推薦",
    radarRec: "雷達推薦",
    radarDesc: "無限推薦串流",
    recPlaylists: "推薦歌單",
    newSongs: "新歌首發",
    playAll: "播放全部",
    songsUnit: "首",
    fmTitle: "私人FM",
    fmDesc: "只屬於你的電台",
    like: "喜歡",
    unlike: "取消喜歡",
    trash: "不喜歡並跳過",
    listeningRadio: "正在收聽電台",
    exitRadio: "離開電台",
    openQam: "開啟快捷選單登入",
    myMusic: "我的音樂",
    myTab: "我的",
    favSongs: "我喜歡",
    listenRank: "聽歌排行",
    createdPlaylists: "自建歌單",
    favPlaylists: "收藏歌單",
    catSongs: "單曲",
    catPlaylists: "歌單",
    catAlbums: "專輯",
    catArtists: "歌手",
    toplists: "榜單",
    hotSongs: "熱門歌曲",
    hotSearch: "熱搜",
    hotTag: "熱",
    newTag: "新",
    lyrics: "歌詞",
    comments: "熱評",
    noComments: "暫無評論",
    queueTitle: "播放佇列",
    queueEmpty: "佇列為空",
    clearQueue: "清空",
    queuePlay: "播放此曲",
    queueCurrentTrack: "目前歌曲",
    queueRadioDescription: "後續歌曲由電台自動推薦。",
    queueUnavailable: "暫時無法讀取播放佇列",
    queueRetry: "重試",
    remove: "移除",
    playNext: "下一首播放",
    addToQueue: "加入佇列末尾",
    favPlaylist: "收藏歌單",
    favPlaylistDone: "已收藏",
    favToPlaylist: "收藏到歌單",
    addedToPlaylist: "已收藏",
    moreActions: "更多操作",
    playError: "無法播放（無版權 / 需登入 / VIP）",
    selectProvider: "請先在快捷選單選擇音樂來源",
    unavailable: "暫時無法使用",
    qqLogin: "QQ 登入",
    wxLogin: "微信登入",
    logout: "登出",
    switchProvider: "切換音樂來源",
    loading: "載入中…",
    back: "返回",
    errInvalidRequest: "請求無效，請重試",
    errTimeout: "請求逾時，請重試",
    errUpstreamTimeout: "音樂來源回應逾時，請稍後重試",
    errProviderStart: "音樂來源啟動失敗，請重試",
    errPlayerStart: "播放器啟動失敗，請嘗試重新安裝外掛",
    errPlayback: "播放失敗，請重試",
    errNetSlow: "網路緩慢，載入逾時，請稍後重試",
    errNetwork: "網路異常，請檢查網路連線",
    errAudio: "音訊裝置異常",
    errLogin: "登入失敗，請重試",
    errLoginDeviceLimit: "登入裝置超限，請在其他裝置登出 QQ 音樂後重試",
    errLoginRestricted: "帳號受限或已被封鎖",
    errLoginRateLimit: "操作過於頻繁，請稍後再試",
    errProvider: "音樂來源出錯",
    vipQqSvip: "超級會員",
    vipQqLuxury: "豪華綠鑽",
    vipQqGreen: "綠鑽",
    vipNcm: "黑膠VIP",
    vipAnnual: "(年費)",
    quality: "音質",
    qualityCap: "音質上限",
    quality_standard: "標準 128k",
    quality_high: "高品質 320k",
    quality_lossless: "無損",
    qualityDesc: "依上限自動降級，無版權或非會員的歌曲仍會以較低音質播放。切歌後生效。",
    storage: "儲存空間",
    cacheUsage: "快取佔用",
    clearCache: "清除快取",
    cacheCleared: "快取已清除",
    clearData: "清除資料",
    clearDataConfirm: "再按一次確認清除",
    clearDataDesc: "登出所有帳號並清空佇列與偏好設定",
  },
  en: {
    music: "Music",
    localMusic: "Local Music",
    localDesc: "Internal / microSD / NAS · No login required",
    localLibraryTitle: "Local Library",
    localFilterPlaceholder: "Filter tracks, artists or albums…",
    localFolders: "Folders",
    localAllTracks: "All Tracks",
    localAlbums: "Albums",
    localArtists: "Artists",
    localUnknownArtist: "Unknown Artist",
    localUnknownAlbum: "Unknown Album",
    localNoMatch: "No matching local tracks",
    localTrackCount: "tracks",
    localPathHint: "Select folders on Steam Deck, microSD, or mounted NAS. Reads ID3/FLAC/M4A tags & cover art.",
    qqDesc: "Sync playlists, Smart Radio & Hi-Res",
    ncmDesc: "Sync Daily Picks, Personal FM & Comments",
    audius: "Audius",
    audiusDesc: "No login · EDM, Lo-Fi & Indie charts + LRCLIB",
    radio: "Global Radio",
    radioDesc: "No login · 40k+ live global stations",
    audiusTrendingRadio: "Trending Stream",
    audiusTrendingDesc: "Non-stop trending tracks",
    audiusLofiRadio: "Lo-Fi & Chill Stream",
    audiusLofiDesc: "Chill beats for gaming",
    radioStations: "Stations",
    radioGenrePacks: "Curated Genres",
    radioTopGlobal: "Top Live Stations",
    radioRegionCharts: "Regions & Charts",
    searchRadioPlaceholder: "Search radio stations or genres…",
    liveBadge: "LIVE",
    sourcePickerHint: "Choose a music source for your Steam Deck",
    qamMiniPlaying: "Playing",
    qamMiniPaused: "Paused",
    volume: "Volume",
    clearFilter: "Clear filter",
    backToAll: "Back to all",
    appearanceAndLang: "Appearance & Language",
    language: "Language",
    langAuto: "System Default (SteamOS)",
    versionLabel: "Version",
    uiStyle: "Visual style",
    uiStyleDesc: "Switch handheld themes live — tuned for Steam Deck LCD & OLED",
    style_material: "Material You Dark",
    style_oled: "OLED True Black",
    style_vinyl: "Warm Vinyl",
    style_cyber: "Cyber Handheld",
    lyricsOnly: "Lyrics Only",
    dualLineMode: "2-Line Mode",
    standardMode: "Standard",
    exitLyricsOnly: "Exit Lyrics",
    oledProtectHint: "OLED Pixel Shift Active",
    gameLyricsTitle: "In-Game 2-Line Lyrics",
    gameLyricsToggle: "Floating 2-line lyrics in games",
    gameLyricsDesc: "Always-on-top over games by default. Touch & drag the lyric pill anywhere on screen. Built-in OLED pixel shift.",
    gameLyricsPos: "Overlay position",
    posTop: "Top of screen",
    posBottom: "Bottom of screen",
    addFolder: "Browse and add folder",
    removeFolder: "Remove folder",
    localEnabled: "Enabled",
    localFolderEnabled: "Folder enabled",
    localFolderExists: "That folder is already added.",
    localFolderLimit: "You can add up to 32 folders.",
    scanMusic: "Scan music",
    localScanPrompt: "Add one or more folders, then scan.",
    localEmpty: "No supported audio files found.",
    localScanError: "Scan failed. Check the path and access permissions.",
    qq: "QQ Music",
    ncm: "NetEase Music",
    openPlayer: "Open player",
    login: "Scan to log in",
    loginQr: "Scan with the mobile app",
    loginWaiting: "Waiting for scan…",
    loginScanned: "Scanned, confirm on your phone",
    loginDone: "Logged in",
    loginTimeout: "QR code expired, try again",
    loginRefuse: "Authorization cancelled",
    loginError: "Login failed, try again",
    searchPlaceholder: "Search songs",
    search: "Search",
    noResults: "No results",
    playPause: "Play / Pause",
    nextTrack: "Next",
    nowPlaying: "Now playing",
    nothingPlaying: "Nothing playing",
    noLyric: "No lyrics",
    recommend: "For You",
    discover: "Discover",
    dailyRec: "Daily picks",
    dailyDesc: "30 songs made for you",
    errNotLoggedIn: "Login required — scan QR in the quick menu",
    smartRadio: "Smart radio",
    guessYouLike: "Guess you like",
    guessDesc: "Based on your taste",
    radarRec: "Radar",
    radarDesc: "Endless stream",
    recPlaylists: "Recommended playlists",
    newSongs: "New releases",
    playAll: "Play all",
    songsUnit: "songs",
    fmTitle: "Personal FM",
    fmDesc: "A station just for you",
    like: "Like",
    unlike: "Unlike",
    trash: "Dislike & skip",
    listeningRadio: "Listening to radio",
    exitRadio: "Exit radio",
    openQam: "Open quick menu to log in",
    myMusic: "My Music",
    myTab: "Me",
    favSongs: "Liked",
    listenRank: "Top played",
    createdPlaylists: "Created",
    favPlaylists: "Favorited",
    catSongs: "Songs",
    catPlaylists: "Playlists",
    catAlbums: "Albums",
    catArtists: "Artists",
    toplists: "Charts",
    hotSongs: "Hot songs",
    hotSearch: "Trending",
    hotTag: "Hot",
    newTag: "New",
    lyrics: "Lyrics",
    comments: "Comments",
    noComments: "No comments",
    queueTitle: "Queue",
    queueEmpty: "Queue is empty",
    clearQueue: "Clear",
    queuePlay: "Play this track",
    queueCurrentTrack: "Current track",
    queueRadioDescription: "Your radio automatically picks what plays next.",
    queueUnavailable: "Queue is temporarily unavailable",
    queueRetry: "Retry",
    remove: "Remove",
    playNext: "Play next",
    addToQueue: "Add to queue",
    favPlaylist: "Save playlist",
    favPlaylistDone: "Saved",
    favToPlaylist: "Add to playlist",
    addedToPlaylist: "Added",
    moreActions: "More",
    playError: "Can't play (no rights / login / VIP)",
    selectProvider: "Pick a source in the quick menu first",
    unavailable: "Temporarily unavailable",
    qqLogin: "Log in with QQ",
    wxLogin: "Log in with WeChat",
    logout: "Log out",
    switchProvider: "Switch source",
    loading: "Loading…",
    back: "Back",
    errInvalidRequest: "Invalid request, try again",
    errTimeout: "Request timed out, try again",
    errUpstreamTimeout: "Music source timed out, try again",
    errProviderStart: "Music source failed to start",
    errPlayerStart: "Player failed to start — try reinstalling the plugin",
    errPlayback: "Playback failed, try again",
    errNetSlow: "Network is slow, loading timed out — try again later",
    errNetwork: "Network error, check your connection",
    errAudio: "Audio device error",
    errLogin: "Login failed, try again",
    errLoginDeviceLimit: "Too many logged-in devices; log out of QQ Music elsewhere and retry",
    errLoginRestricted: "Account restricted or banned",
    errLoginRateLimit: "Too many attempts; try again later",
    errProvider: "Music source error",
    vipQqSvip: "Super VIP",
    vipQqLuxury: "Luxury VIP",
    vipQqGreen: "Green VIP",
    vipNcm: "Vinyl VIP",
    vipAnnual: " (Annual)",
    quality: "Audio quality",
    qualityCap: "Quality cap",
    quality_standard: "Standard 128k",
    quality_high: "High 320k",
    quality_lossless: "Lossless",
    qualityDesc:
      "Falls back automatically: tracks without rights or needing a subscription still play at a lower quality. Applies from the next track.",
    storage: "Storage",
    cacheUsage: "Cache used",
    clearCache: "Clear cache",
    cacheCleared: "Cache cleared",
    clearData: "Clear data",
    clearDataConfirm: "Press again to confirm",
    clearDataDesc: "Logs out all accounts; clears queue & preferences",
  },
  ja: {
    music: "音楽",
    localMusic: "ローカル音楽",
    localDesc: "本体 / microSD / マウント済み NAS · ログイン不要",
    localLibraryTitle: "ローカルライブラリ",
    localFilterPlaceholder: "曲名・アーティスト・アルバムを絞り込み…",
    localFolders: "フォルダ",
    localAllTracks: "すべての曲",
    localAlbums: "アルバム",
    localArtists: "アーティスト",
    localUnknownArtist: "不明なアーティスト",
    localUnknownAlbum: "不明なアルバム",
    localNoMatch: "一致するローカル曲が見つかりません",
    localTrackCount: "曲",
    localPathHint: "Steam Deck 本体・microSD・NAS の音楽フォルダを選択。タグと埋め込みアートを自動読込します。",
    qqDesc: "プレイリスト・スマートラジオ・高音質を同期",
    ncmDesc: "デイリーおすすめ・パーソナルFM・コメントを同期",
    audius: "Audius 音楽",
    audiusDesc: "ログイン不要 · EDM / Lo-Fi / インディーランキング + 自動歌詞",
    radio: "グローバルラジオ",
    radioDesc: "ログイン不要 · 4万+ のライブ配信局（Lo-Fi / シンセウェーブ / ゲーム）",
    audiusTrendingRadio: "トレンドラジオ",
    audiusTrendingDesc: "人気のインディー＆エレクトロ楽曲を連続再生",
    audiusLofiRadio: "Lo-Fi リラックスラジオ",
    audiusLofiDesc: "ゲームプレイや深夜のリラックスに最適",
    radioStations: "ステーション",
    radioGenrePacks: "テーマ別ラジオ",
    radioTopGlobal: "世界の人気ライブ局",
    radioRegionCharts: "地域・人気ランキング",
    searchRadioPlaceholder: "ラジオ局やジャンルを検索（例：lofi、synthwave、jazz）…",
    liveBadge: "配信中",
    sourcePickerHint: "再生する音楽ソースを選択してください",
    qamMiniPlaying: "再生中",
    qamMiniPaused: "一時停止中",
    volume: "音量",
    clearFilter: "絞り込みを解除",
    backToAll: "すべてに戻る",
    appearanceAndLang: "外観と言語",
    language: "表示言語",
    langAuto: "システム設定 (SteamOS)",
    versionLabel: "バージョン",
    uiStyle: "UI スタイル",
    uiStyleDesc: "Steam Deck 画面・OLED に最適化したテーマを即時切替",
    style_material: "Material You ダーク",
    style_oled: "OLED トゥルーブラック",
    style_vinyl: "ヴィンテージレコード",
    style_cyber: "サイバーハンドヘルド",
    lyricsOnly: "歌詞のみ",
    dualLineMode: "2行モード",
    standardMode: "標準表示",
    exitLyricsOnly: "歌詞表示を終了",
    oledProtectHint: "OLED 焼き付き防止シフト有効",
    gameLyricsTitle: "ゲーム中2行歌詞",
    gameLyricsToggle: "ゲーム中に2行フローティング歌詞を表示",
    gameLyricsDesc: "デフォルトでゲーム画面の最前面に固定表示。歌詞を長押しドラッグして任意の位置に移動可能（OLED 焼き付き防止シフト対応）",
    gameLyricsPos: "表示位置",
    posTop: "画面上部",
    posBottom: "画面下部",
    addFolder: "フォルダを参照して追加",
    removeFolder: "フォルダを削除",
    localEnabled: "有効",
    localFolderEnabled: "フォルダを有効化しました",
    localFolderExists: "このフォルダは既に追加されています。",
    localFolderLimit: "追加できるフォルダは最大 32 件です。",
    scanMusic: "音楽をスキャン",
    localScanPrompt: "1つ以上のフォルダを追加してからスキャンしてください。",
    localEmpty: "対応する音声ファイルが見つかりませんでした。",
    localScanError: "スキャンに失敗しました。パスと権限を確認してください。",
    qq: "QQ ミュージック",
    ncm: "NetEase ミュージック",
    openPlayer: "プレーヤーを開く",
    login: "QR コードでログイン",
    loginQr: "モバイルアプリでスキャン",
    loginWaiting: "スキャン待機中…",
    loginScanned: "スキャン完了、スマホで確認してください",
    loginDone: "ログイン成功",
    loginTimeout: "QR コードの期限切れです。再試行してください",
    loginRefuse: "認証がキャンセルされました",
    loginError: "ログインに失敗しました。再試行してください",
    searchPlaceholder: "曲を検索",
    search: "検索",
    noResults: "結果なし",
    playPause: "再生 / 一時停止",
    nextTrack: "次の曲",
    nowPlaying: "再生中",
    nothingPlaying: "再生中の曲はありません",
    noLyric: "歌詞なし",
    recommend: "おすすめ",
    discover: "見つける",
    dailyRec: "デイリーおすすめ",
    dailyDesc: "あなた向けに厳選した 30 曲",
    errNotLoggedIn: "ログインが必要です（クイックメニューから QR 認証）",
    smartRadio: "スマートラジオ",
    guessYouLike: "あなたへのおすすめ",
    guessDesc: "再生傾向をもとに選曲",
    radarRec: "レーダー",
    radarDesc: "無限ストリーミング",
    recPlaylists: "おすすめプレイリスト",
    newSongs: "新着トラック",
    playAll: "すべて再生",
    songsUnit: "曲",
    fmTitle: "パーソナルFM",
    fmDesc: "あなただけのステーション",
    like: "いいね",
    unlike: "いいね解除",
    trash: "スキップして除外",
    listeningRadio: "ラジオを再生中",
    exitRadio: "ラジオを終了",
    openQam: "クイックメニューを開いてログイン",
    myMusic: "マイミュージック",
    myTab: "マイページ",
    favSongs: "お気に入り",
    listenRank: "よく聴く曲",
    createdPlaylists: "作成したリスト",
    favPlaylists: "保存したリスト",
    catSongs: "楽曲",
    catPlaylists: "プレイリスト",
    catAlbums: "アルバム",
    catArtists: "アーティスト",
    toplists: "チャート",
    hotSongs: "人気曲",
    hotSearch: "急上昇",
    hotTag: "人気",
    newTag: "新着",
    lyrics: "歌詞",
    comments: "コメント",
    noComments: "コメントなし",
    queueTitle: "再生キュー",
    queueEmpty: "キューは空です",
    clearQueue: "クリア",
    queuePlay: "この曲を再生",
    queueCurrentTrack: "現在の曲",
    queueRadioDescription: "次の曲はラジオから自動選曲されます。",
    queueUnavailable: "再生キューを読み込めません",
    queueRetry: "再試行",
    remove: "削除",
    playNext: "次に再生",
    addToQueue: "キューに追加",
    favPlaylist: "リストを保存",
    favPlaylistDone: "保存済み",
    favToPlaylist: "リストに追加",
    addedToPlaylist: "追加済み",
    moreActions: "その他",
    playError: "再生できません（権利・ログイン・VIP）",
    selectProvider: "先にクイックメニューで音楽ソースを選択してください",
    unavailable: "現在利用できません",
    qqLogin: "QQ でログイン",
    wxLogin: "WeChat でログイン",
    logout: "ログアウト",
    switchProvider: "ソースを切替",
    loading: "読み込み中…",
    back: "戻る",
    errInvalidRequest: "無効なリクエストです",
    errTimeout: "リクエストがタイムアウトしました",
    errUpstreamTimeout: "音楽ソースの応答がタイムアウトしました",
    errProviderStart: "音楽ソースの起動に失敗しました",
    errPlayerStart: "プレーヤーの起動に失敗しました。再インストールを試してください",
    errPlayback: "再生に失敗しました",
    errNetSlow: "通信が不安定でタイムアウトしました",
    errNetwork: "ネットワークエラーです。接続を確認してください",
    errAudio: "オーディオデバイスエラー",
    errLogin: "ログインに失敗しました",
    errLoginDeviceLimit: "ログイン端末数の上限です。他の端末からログアウトして再試行してください",
    errLoginRestricted: "アカウントが制限または停止されています",
    errLoginRateLimit: "操作が多すぎます。しばらくしてから再試行してください",
    errProvider: "音楽ソースエラー",
    vipQqSvip: "スーパーVIP",
    vipQqLuxury: "デラックスVIP",
    vipQqGreen: "グリーンVIP",
    vipNcm: "バイナルVIP",
    vipAnnual: "(年間)",
    quality: "音質",
    qualityCap: "最大音質",
    quality_standard: "標準 128k",
    quality_high: "高音質 320k",
    quality_lossless: "ロスレス",
    qualityDesc: "上限に応じて自動調整されます。次の曲から反映されます。",
    storage: "ストレージ",
    cacheUsage: "キャッシュ使用量",
    clearCache: "キャッシュ削除",
    cacheCleared: "キャッシュを削除しました",
    clearData: "データを初期化",
    clearDataConfirm: "もう一度押して確定",
    clearDataDesc: "全アカウントからログアウトし、キューと設定を消去します",
  },
  ko: KO,
  ru: RU,
  de: DE,
  fr: FR,
  es: ES,
  "pt-BR": PT_BR,
  pl: PL,
  it: IT,
};

function detectSystemLang(): Lang {
  try {
    const preferred = navigator.languages?.length
      ? navigator.languages
      : [navigator.language || ""];
    for (const raw of preferred) {
      const lower = (raw || "").toLowerCase();
      if (lower.startsWith("zh")) {
        if (
          lower.includes("hant") ||
          lower.includes("zh-tw") ||
          lower.includes("zh-hk") ||
          lower.includes("zh-mo")
        ) {
          return "zh-TW";
        }
        return "zh";
      }
      if (lower.startsWith("ja")) return "ja";
      if (lower.startsWith("ko")) return "ko";
      if (lower.startsWith("ru")) return "ru";
      if (lower.startsWith("de")) return "de";
      if (lower.startsWith("fr")) return "fr";
      if (lower.startsWith("es")) return "es";
      if (lower.startsWith("pt")) return "pt-BR";
      if (lower.startsWith("pl")) return "pl";
      if (lower.startsWith("it")) return "it";
      if (lower.startsWith("en")) return "en";
    }
  } catch {
    /* fallback below */
  }
  return "en";
}

function loadLangPref(): LangPref {
  try {
    const v = localStorage.getItem(LANG_KEY);
    if (v && LANG_PREFS.includes(v as LangPref)) {
      return v as LangPref;
    }
  } catch {
    /* ignore */
  }
  return "auto";
}

let currentPref: LangPref = loadLangPref();
let currentLang: Lang = currentPref === "auto" ? detectSystemLang() : currentPref;

const listeners = new Set<() => void>();

export function getLangPref(): LangPref {
  return currentPref;
}

export function getResolvedLang(): Lang {
  return currentLang;
}

export function onLangChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setLangPref(next: LangPref): void {
  currentPref = next;
  currentLang = next === "auto" ? detectSystemLang() : next;
  try {
    localStorage.setItem(LANG_KEY, next);
  } catch {
    /* ignore */
  }
  for (const fn of [...listeners]) {
    try {
      fn();
    } catch {
      /* isolate listener errors */
    }
  }
}

export function useLang(): { pref: LangPref; lang: Lang } {
  const [, setTick] = useState(0);
  useEffect(() => onLangChange(() => setTick((n) => n + 1)), []);
  return { pref: currentPref, lang: currentLang };
}

export function langOptionLabel(pref: LangPref): string {
  switch (pref) {
    case "auto":
      return `🌐 ${t("langAuto")}`;
    case "zh":
      return "简体中文";
    case "zh-TW":
      return "繁體中文";
    case "en":
      return "English";
    case "ja":
      return "日本語";
    case "ko":
      return "한국어";
    case "ru":
      return "Русский";
    case "de":
      return "Deutsch";
    case "fr":
      return "Français";
    case "es":
      return "Español";
    case "pt-BR":
      return "Português (Brasil)";
    case "pl":
      return "Polski";
    case "it":
      return "Italiano";
  }
}

export function t(key: I18nKey): string {
  return STRINGS[currentLang]?.[key] ?? STRINGS.en[key] ?? STRINGS.zh[key] ?? key;
}

const LOCALE_TAGS: Record<Lang, string> = {
  zh: "zh-CN",
  "zh-TW": "zh-TW",
  en: "en-US",
  ja: "ja-JP",
  ko: "ko-KR",
  ru: "ru-RU",
  de: "de-DE",
  fr: "fr-FR",
  es: "es-ES",
  "pt-BR": "pt-BR",
  pl: "pl-PL",
  it: "it-IT",
};

const FORMATTER_CACHE: Partial<Record<Lang, Intl.NumberFormat>> = {};

export function fmtCount(n: number): string {
  try {
    let fmt = FORMATTER_CACHE[currentLang];
    if (!fmt) {
      fmt = new Intl.NumberFormat(LOCALE_TAGS[currentLang], {
        notation: "compact",
        maximumFractionDigits: 1,
      });
      FORMATTER_CACHE[currentLang] = fmt;
    }
    return fmt.format(n);
  } catch {
    return String(n);
  }
}
