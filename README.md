<div align="center">

![台灣古蹟 3D 場景網頁版 — 淡水紅毛城 × 台北城](screenshots/social-preview.png)

# 🏛️ 台灣古蹟 3D 場景網頁版（淡水紅毛城 × 台北城）

**把 20 年前（2003–2008）用 GtkRadiant 為《Wolfenstein: Enemy Territory》手工打造的台灣古蹟地圖，完整重現在現代瀏覽器中！**

[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-16a34a?logo=githubpages&logoColor=white)](https://pondahai.github.io/et-honmao-taipei/)
[![Three.js](https://img.shields.io/badge/Three.js-r160-000000?logo=three.js&logoColor=white)](https://threejs.org/)
[![idTech 3](https://img.shields.io/badge/Engine-idTech%203%20%2F%20IBSP%20v47-1e40af)](#技術亮點)
[![Physics](https://img.shields.io/badge/Physics-RTCW%20%2F%20ET%20bg__pmove-0284c7)](#rtcw-規格第一人稱重力與碰撞)
[![Author](https://img.shields.io/badge/GitHub-pondahai-181717?logo=github)](https://github.com/pondahai)

### 👉 **[點此直接開啟線上 3D 場景試玩（GitHub Pages）](https://pondahai.github.io/et-honmao-taipei/)**

</div>

---

## 💬 作者心得

> 今天嘗試把舊硬碟裡的陳年資料用 **Gemini** 做整理，沒想到效果出奇的好——不只幫我把當年做一半的古蹟場景地圖與遺失模型都找出來復原，還直接轉寫成可以在瀏覽器跑的 3D 互動網頁（連 RTCW 的重力碰撞、開門與爆破機關都一起還原了），讓我這顆可憐的碳基大腦模型的殘餘記憶又恢復了一點點！  
> 另外說明一下，這次完全依照當年的**原進度原汁原味復原**，沒有額外補完未完工區域，因此呈現的是當年做到一半、尚未完成的場景原貌。

---

## 📖 緣起與特色

這組場景源自 2003–2008 年間在舊硬碟中保存的 **Wolfenstein: Enemy Territory (RTCW)** 自製地圖專案：
- **淡水紅毛城（`honmao.bsp`）**：紅毛城主堡、砲台坡道、英國領事官邸紅磚拱廊與綠釉花瓶欄杆、室內藏品「蟠龍花瓶」與「紅毛城鑰匙」。
- **台北城（`taipei.bsp`）**：保安宮傳統飛簷廟宇與龍柱、復古台北車站與冒煙蒸汽火車頭、地圖中央的**台灣鐵道飯店**、鐵道末端的**台灣電力株式會社**、以及**兩座台北城門（含北門承恩門）**，完整保留原始 q3map2 烘焙光照貼圖。

透過自製 Python 解析管線，將原始 **IBSP v47** 幾何、**貝茲曲面（Bezier Patch）**、**4,409 條 `.shader` 定義**、**BSP 碰撞樹** 與 **`.md3` / `.ms3d` 3D 物件** 轉換為輕量二進位格式，無需安裝任何老遊戲即可在瀏覽器以 60 FPS 即時探索！

---

## 📸 場景實拍一覽

### 1. 淡水紅毛城（Honmao）

| 紅毛城主堡與英國領事官邸（正午光影） | 淡水夕陽全景鳥瞰（黃昏光影） |
| :---: | :---: |
| ![紅毛城主堡](screenshots/honmao_fort.png) | ![紅毛城黃昏全景](screenshots/honmao_overview.png) |

| 英國領事官邸走廊與花瓶欄杆（`parapet_vase.ms3d` 原版還原） | 室內目標藏品：蟠龍花瓶（`pan_long_vase.md3`） |
| :---: | :---: |
| ![英國領事官邸花瓶欄杆](screenshots/honmao_consulate_vases.png) | ![蟠龍花瓶](screenshots/honmao_panlong_vase.png) |

### 2. 台北城歷史建築群（Taipei）

| 保安宮廟宇飛簷與龍柱（黃昏光影） | 台北城鳥瞰全景（廟宇・鐵道飯店・城門・街區） |
| :---: | :---: |
| ![保安宮廟宇](screenshots/taipei_temple_roof.png) | ![台北城全景](screenshots/taipei_overview.png) |

| 蒸汽火車頭與鐵道月台（含動態冒煙煙囪） | 復古台北車站（含雙開感應自動門 `stationdoor1`） |
| :---: | :---: |
| ![蒸汽火車頭](screenshots/taipei_locomotive.png) | ![台北車站](screenshots/taipei_station.png) |

| 台灣鐵道飯店（地圖中央巴洛克建築） | 台灣電力株式會社（鐵道末端・黃昏） |
| :---: | :---: |
| ![台灣鐵道飯店](screenshots/taipei_railway_hotel.png) | ![台灣電力株式會社](screenshots/taipei_electric_power.png) |

| 台北城門（一）石砌拱門與紅柱城樓 | 台北城門（二）北門承恩門風格紅磚城樓 |
| :---: | :---: |
| ![台北城門一](screenshots/taipei_city_gate.png) | ![台北城門二](screenshots/taipei_city_gate2.png) |

---

## ✨ 技術亮點

### 🎮 RTCW 規格第一人稱重力與碰撞
不同於一般網頁 3D 檢視器的自由飄浮，本專案直接匯出原版 `.bsp` 的 **Planes / Nodes / Leafs / Brushes** 碰撞樹，在瀏覽器中實作 idTech 3 的 `CM_BoxTrace`（掃掠 AABB 碰撞）與 `bg_pmove` 物理引擎：
- **原版玩家體積**：`[-18, -18, -24]` ~ `[+18, +18, +48]`（站高 72u、蹲高 48u、視點高度 40u → 16u）
- **原版物理常數**：重力 `800 u/s²`、跳躍初速 `270 u/s`（跳高 45.6u）、移動 `320 u/s` / 衝刺 `384 u/s`
- **階梯與梯子**：自動跨越 `STEPSIZE = 18u` 階梯、斜坡滑行（`normal.z ≥ 0.7`）、支援 `SURF_LADDER` 攀爬，並可按 **`N`** 隨時切換穿牆飛行模式。

### 🚪 原版地圖機關完整復刻
解析地圖實體與 `honmao.script`，重現當年的遊戲互動：
- **旋轉門 (`func_door_rotating`)**：正確歸位門軸，對準按 **`E`** 或左鍵開關；台北車站雙開門（`stationdoor1` + `trigger_multiple`）靠近自動感應開啟。
- **可破壞障礙物 (`func_explosive`)**：對準按 **`E`** 或左鍵擊碎，產生 3D 碎片飛散物理與爆破音效，並即時解除碰撞開闢通道。
- **任務目標與撤離區 (`team_CTF_blueflag` / `redflag` + `trigger_flagonly_multiple`)**：拾取原版 `pan_long_vase.md3`（蟠龍花瓶）與 `honmaokey.md3`（紅毛城鑰匙），帶回撤離區觸發任務完成。
- **醫療／彈藥補給架 (`misc_cabinet_health` / `supply`)**：還原 `stand_health.md3` / `stand_ammo.md3`，靠近自動補充右下角 RTCW 風格 HUD 生命與彈藥。
- **動態煙霧 (`target_smoke`)** 與 **Web Audio 即時合成音效**（腳步、跳躍、開關門、爆破、拾取）。

### ☀️ 真實光影與日照時段
- **即時柔和陰影 (`PCFSoftShadowMap`, 2048×2048)** + **PBR 環境反射 (IBL)**，並與 `taipei` 原版 16 張 q3map2 烘焙光照貼圖平衡融合。
- 內建 **正午 / 黃昏 / 夜晚** 一鍵切換與 **`L` 鍵隨身手電筒**。

---

## 🚀 快速啟動

### 方式一：GitHub Pages 線上遊覽
直接開啟 **[https://pondahai.github.io/et-honmao-taipei/](https://pondahai.github.io/et-honmao-taipei/)** ，完全不需安裝遊戲或架設後端伺服器。

### 方式二：本機執行
Windows 使用者直接雙擊 `啟動檢視器.bat`，或於此資料夾執行：
```bash
python -m http.server 8080
```
接著以瀏覽器開啟 `http://localhost:8080/`。

---

## 🕹️ 操作說明

| 按鍵 / 操作 | 軌道檢視模式 | RTCW 第一人稱模式 |
| --- | --- | --- |
| **`Tab`** | 切換至第一人稱 | 切換至軌道檢視 |
| **滑鼠左鍵** | 拖曳旋轉視角 | 鎖定滑鼠 / 互動開門與破壞障礙物 |
| **`W A S D`** | — | 移動（`Shift` 衝刺） |
| **`Space`** | — | 跳躍（穿牆模式為上升） |
| **`C` / `Ctrl`** | — | 蹲下（穿牆模式為下降） |
| **`E`** | — | 開關門／破壞障礙物 |
| **`N`** | — | 切換「RTCW 重力碰撞 / 穿牆飛行」 |
| **`L` / `R` / `H`** | 手電筒 / 重設視角 / 隱藏介面 | 手電筒 / 回到出生點 / 隱藏介面 |

> 📱 **手機／平板觸控模式**：於觸控裝置或窄螢幕會自動啟用（電腦版亦可點選右上角「**手機模式**」或加上 `?mobile=1` 切換）。支援頂部快捷列、收合式選單，以及第一人稱**左手虛擬搖桿（推滿自動衝刺）＋右手拖曳轉向＋跳躍／蹲下／互動／飛行／手電筒**觸控按鍵。

---

## 📂 專案結構

```text
web_viewer/
├── index.html               # Three.js WebGL 3D 檢視器主程式
├── rtcw_physics.js          # idTech 3 / RTCW BSP 樹掃掠碰撞與物理引擎
├── map_interactions.js      # 原版地圖機關（門、可破壞物、目標、補給、煙霧、音效）
├── convert_bsp.py           # IBSP v47 + Shader + MD3/MS3D 轉換腳本
├── capture_screenshots.py   # 自動化 WebGL 截圖腳本
├── 啟動檢視器.bat             # Windows 一鍵本機伺服器啟動檔
├── data/                    # 轉換後的場景 JSON、幾何 .bin 與碰撞樹 .col.bin
├── assets/                  # 轉換後的貼圖與外部光照貼圖
└── screenshots/             # README 截圖與 1280×640 GitHub 社群開版圖
```

---

<div align="center">
Made with nostalgia & Three.js by <a href="https://github.com/pondahai">pondahai</a>
</div>
