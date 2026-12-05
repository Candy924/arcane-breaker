# 魔法破壞者 · ARCANE BREAKER v1.0.6

一個可直接在瀏覽器玩的 **3D 開放世界單刀切割原型**。

- **只有一刀**：直線斬。沒有技能輪、沒有星爆、沒有連鎖；專注把手勢、切面與物理做好。
- **同一棟建築可以無限次切割**：切完上半段，可以再切下半段、再切殘段、再切更小的殘段。
- **切面方向由你的手勢決定**：斜著畫 → 斜切；垂直畫 → 縱切；橫著畫 → 橫切。
- **劍氣很明顯**：三層直線能量刃 + 全螢幕直線刀光、鏡頭震動、手機震動、音效。
- **沒有彎曲月牙刀光**：已移除 crescent/projectile 弧光，只保留直線劍氣與切口閃光。
- **手機 / 平板可玩**：左搖桿移動、單指劃斬、雙指轉視角。
- **沒有 voxel 方塊爆炸**：切口是真正的平面，切下的部分會沿著切面往下滑、慢慢傾倒；落地後先裂成 4 塊散開，才變成混凝土廢墟。
- **無限外環城市**：以玩家為中心串流生成 54m chunk 的外環街區；離開 340m 後卸載，回頭會重新生成。
- **完全平地城市**：沒有山區、丘陵與浮空島；整張地圖是沒有盡頭的道路網與街區。
- **高密度外環**：每個 54m chunk 生成 8–12 棟建築，起始約 120 棟，最多 720 棟。
- **手機任意位置斬擊**：觸控起點就是切口位置；不再是螢幕中央固定十字。
- **玩家畫什麼就出什麼**：預覽軌跡與劍氣都沿著實際筆跡生成；畫波浪就是波浪，不再自動拉成直線。
- **劍氣改成極細線**：只保留約 1–3px 的淡青色筆跡劍氣，幾乎看不見但確實存在；不會再出現粗大白帶。
- **技能回饋強化**：施放時右側技能卡變成金色特殊技能卡，手機顯示縮小版；搭配技能列高亮、閃光、震動與獨立音效。
- **特效全面重做**：多層小半徑衝擊環、碎石噴射、火花、塵土、強光與更強鏡頭震動；技能再加上全螢幕長直裂線、貫穿城市的 420m 光束與技能卡。
- **首次切割才爆炸**：同一棟建築第一次被切開時才有爆炸、粉塵、火花與衝擊音；後續再切只留下切口與碎片，不再重複大爆炸。
- **攻擊距離加倍**：一般斬擊換算距離 ×2，上限 360m；空間斬延長到 420m，技能範圍大於一般斬擊。外環可見距離 430m。
- **三階斬擊技能**：
  - **10 棟 → 空間斬**：畫出夠長的直線斬，沿直線切穿前方 420m 內的所有建築並全部腰斬。
  - **100 棟 → 崩界斬**：畫 Z 字，三道平行裂縫同時切開街區。
  - **1000 棟 → 終焉 · 無相**：連續畫兩圈，多方向切碎半徑 82m 的整個區域。
- **技能進度**：累積斬擊過的獨立建築數量會存到瀏覽器，重開仍保留；HUD 左下會顯示解鎖進度。
- **真實切口**：切面使用混凝土骨材、樓板帶、裂縫、鏽蝕鋼筋與凹凸貼圖；邊緣改成暗色混凝土斷面，不再是發光假面。
- **慢速晝夜**：一輪約 10 分鐘；太陽、環境光、霧、道路鋪面與整張無限地圖同步受日照影響。
- **所有地面都有鋪面**：道路、人行道與街區地坪形成連續的城市地板。
- **道路與汽車**：54m 街區道路、路緣、人行道、30 台行駛汽車、中央與外環學校。
- **可切路燈**：路燈也是同一套平面切割物件，會斷成兩半並噴出金屬火花。
- **可切汽車**：汽車可被同一道劍氣切成兩半，金屬火花與碎片會噴出。
- **第一人稱手掌模型**：畫面右下角有拇指、食指、中指的小手；施放時會朝著斬擊方向揮動。
- **距離影響到達時間**：劍氣以 72–142 m/s 前進，近的建築先被切開，遠的建築較晚才出現切口與閃光。
- **可選解析度**：暫停選單可選 50% / 75% / 100% / 125% / 自動，並記住選擇。
- **真實攝影機手勢**：暫停選單可開啟 webcam；伸出拇指、食指、中指，朝想斬的方向滑動即可施放。影像只在瀏覽器本機處理。
- **一般路人**：14 個低多邊形市民在街上行走、被斬擊後逃開；路人也可以被同一刀切成兩半。
- **材質不同結果**：混凝土、石材、木材、玻璃、金屬、血肉各有不同的切口顏色、塵土、火花、碎石數量與音色。
- **切開的瞬間**：切口邊緣噴出對應材質的塵土與火花、播放材質化爆炸低頻與震動。
- **落地之後**：樓塊先出現裂解／散架動畫，再爆出塵雲、閃光、衝擊波與對應材質的碎石堆。

![開場](screenshots/intro.png)

![一刀與劍氣](screenshots/slash.png)

![同一棟反覆切割](screenshots/collapse.png)

![切割塵土](screenshots/dust.png)

![街上的路人](screenshots/people.png)

![道路、汽車與第一人稱手掌](screenshots/city.png)

![自由筆跡劍氣](screenshots/freehand.png)

![技能施放回饋](screenshots/skillcast.png)

![空間斬直線貫穿](screenshots/spatial.png)

![三階斬擊技能與解鎖進度](screenshots/skills.png)

![混凝土切口、骨材與樓板帶](screenshots/cutface.png)

![崩塌後的碎石堆](screenshots/aftermath.png)

![平板觸控](screenshots/tablet_cut.png)

---

## 雲端部署與更新

本專案由 GitHub Pages 托管，網址：

**https://candy924.github.io/arcane-breaker/**

- push 到 `main` → GitHub Actions 自動部署（`.github/workflows/pages.yml`）。
- 每次部署會把 `version.json` 蓋上本次 `run_number` / commit。
- 遊戲載入後每 60 秒檢查一次 `version.json`；發現新版本時，畫面頂端會出現「雲端已更新」與「重新整理」按鈕。
- 本機仍可照下面的 `python -m http.server` 方式開發。

---

## 立即遊玩

```powershell
python -m http.server 4173 --bind 127.0.0.1
```

打開 **http://127.0.0.1:4173/**。

### 桌面

| 輸入 | 動作 |
|---|---|
| `W A S D` | 移動 |
| `Shift` | 疾走 |
| `Space` | 跳躍 |
| 滑鼠 | 環顧 |
| 按住左鍵拖曳 | 劃出斬擊，放開施放 |
| `Esc` | 暫停 |
| `M` | 靜音 |
| `R` | 重置世界 |

### 暫停選單

- **解析度**：50% / 75% / 100% / 125% / 自動。
- **真實攝影機手勢**：開啟 webcam 後，伸出拇指、食指、中指，朝想斬擊的方向滑動。建議在光線充足、手部完整入鏡時使用；影像只在瀏覽器本機處理。

### 手機 / 平板

| 輸入 | 動作 |
|---|---|
| 左下虛擬搖桿 | 移動（推到底疾走） |
| **單指在畫面上劃** | 在手指按下的位置劃出斬擊；切口就在那個位置，放開施放 |
| **雙指拖曳** | 轉視角 |
| 右下「跳」 | 跳躍 |
| 右下「II」 | 暫停 |

> 建議橫向遊玩。手機預設關閉即時陰影、pixelRatio=0.75，以換取幀數。

---

## 一刀，任意方向

手勢方向 → `swing`；相機方向 → `aim`：

```js
normal = normalize(cross(aim, swing))
```

- **橫向劃**：`normal` 朝上/下 → 水平切面。
- **垂直劃**：`normal` 水平 → 垂直切面。
- **斜向劃**：`normal` 同時有水平與垂直分量 → 真正的斜切面。
- 不再把斜切吸附成水平/垂直；切面完全照手勢方向。
- 切口沿著螢幕上的刀光方向出現。

### 咒距

```js
reach = clamp(screenPathLengthPx * 0.2, 8, 400); // 5 px = 1 m
```

畫 300px → 60m；600px → 120m；最長 400m。HUD 會即時顯示咒距。
視線內、咒距內、被切割平面掃過的**站立建築**都會被切開；一刀可以切一整排。

---

## 為什麼可以無限切？

City 不再把建築當成「一次性可破壞物件」，而是維護一棵 **fragment tree**：

```text
building
└─ fragment（凸點雲 + 半空間約束 + 裁切視覺 + 剛體 + 切面 cap）
   ├─ child A（新的凸點雲、繼承舊切面、加上新切面）
   └─ child B
```

每一刀：

1. 世界平面轉到該 fragment 的 local space。
2. 用 `ConvexHull` 找出平面與凸點雲的相交多邊形。
3. 把點雲切成兩個子凸集；兩邊都繼承舊切面，再加上新切面。
4. 每個子 fragment 重新建立：
   - 使用 `THREE.Plane` 陣列裁切完整建築克隆（牆、窗、簷口、陽台一起切）。
   - 從凸點雲重建**所有**切面 cap + 發光刀痕。
   - 其中一邊保留 static convex hull；另一邊成為 dynamic convex hull 剛體。
5. 舊 fragment 的視覺、cap、剛體全部移除。

所以切下來的靜止殘段仍然是一個完整 fragment，可以再被下一刀切；掉落中的 dynamic fragment 也可以再被平面切開，切成更小的剛體。

### 切口

- 切面是單一數學平面，沒有鋸齒、沒有方塊階梯。
- 牆體、窗框、窗戶、裝飾線腳都在同一平面被裁掉。
- 封口用混凝土切面貼圖；邊緣是一圈 additive 發光刀痕。
- 上半段與下半段切面完全對齊；倒下時看得到平整的斷面。

---

## 物理

使用 **cannon-es 0.20**：

- 站立 fragment：static convex hull，玩家不能穿牆。
- 被切下的一側：dynamic convex hull，有質量、慣性、摩擦。
- 切割時給一個沿刀勢 + 外側的初速，加上 9cm 的 hairline kerf，讓切口在單幀內就看得出來。
- 撞到地面或其他建築時觸發粉塵、震動與低頻撞擊聲。
- 沒有方塊碎屑；建築保持大塊完整。

- 所有 fragment（static 殘段與 dynamic 掉落件）都可以再被平面切開；真正「無限」。

---

## 劍氣與回饋

每次施放：

- **三層能量刃**：從玩家延伸到切點，additive shader，帶核心白熱線。
- **三片新月劍氣**：沿手勢方向飛行，帶 drag/trail。
- **全螢幕刀光**：沿手勢方向貫穿畫面，有 glow、白熱核心與 afterimage。
- **鏡頭震動**：`effects.shake`，高速/高鋒利度更強。
- **手機震動**：`navigator.vibrate([...])`（Android Chrome；iOS Safari 不支援）。
- **音效**：whoosh、金屬 shing、石材切開、撞擊、低頻共鳴。
- **HUD**：切割刀數、斷裂碎片、連段、世界切裂度。
- **桌面法術卡**：筆速、鋒利度、咒距、切斷片段、切面方向。

---

## 建築

- 平滑圓角擠出量體、退台、倒角；不是 voxel。
- 程序化混凝土/石材紋理、bump map。
- 獨立窗框玻璃、亮窗、每層窗台線、簷口、角柱、壁柱、陽台、屋頂設備、尖頂、天線。
- 19 棟建築；切割時所有細節一起被平面裁切。

---

## 程式結構

```text
magic-openworld/
├─ index.html
├─ styles.css
├─ vendor/
│  ├─ three.module.js
│  ├─ cannon-es.js
│  ├─ BufferGeometryUtils.js
│  ├─ geometries/ConvexGeometry.js
│  └─ math/ConvexHull.js
└─ src/
   ├─ main.js        # 啟動、主迴圈、選單、手機品質、除錯 API
   ├─ world.js       # 天空、地形、城市道具、燈光
   ├─ buildings.js   # 平滑建築、窗框、簷口、hull 取樣點
   ├─ city.js        # fragment tree、凸切割、cap、刀痕、剛體
   ├─ physics.js     # cannon-es、convex hull、static/dynamic body
   ├─ gesture.js     # 單一刀勢、方向、速度、咒距
   ├─ spells.js      # 劍氣、全螢幕刀光、震動、音效
   ├─ effects.js     # 粉塵、火花、閃光、鏡頭震動
   ├─ player.js      # FPS、桌面滑鼠、手機搖桿/雙指視角/單指斬
   ├─ ui.js          # HUD、法術卡、刀光 canvas、選單
   └─ audio.js       # 程序化音效
```

---

## 效能（v1.0.6）

預設是 **效能模式**；想要即時陰影可加 `?quality=high`。

- 建築：把牆體、簷口、屋頂、門、壁柱合併成 **1 個 vertex-color mesh**；19 棟窗戶各自合併成 **1 個 InstancedMesh**。每棟從 8 draw calls 降到 2。
- 世界：靜態 opaque / additive 裝飾按材質批次合併；40+ 條道路、攤位、岩石、燈柱不再各自 draw call。
- 切割：同一 fragment 的所有封口 cap 合併成 1 個 mesh，所有發光刀痕合併成 1 個 mesh。
- 碎石：整座城市的碎石只用 **1 個 InstancedMesh**，沒有逐塊 physics body；只用小型彈道動畫落地。
- 物理：fragment 用 **box collider**（不是 convex hull）＋固定 30Hz step；碰撞盒會依切面內縮，避免兩個 sibling 一開始就互穿而被彈飛。
- 渲染：預設 pixelRatio 0.75、無即時 shadow map、PCF 1024 只在 `quality=high` 開啟；加入便宜的建築接觸陰影。
- Overlay：移除全螢幕 `mix-blend-mode`；閒置時完全跳過 2D 刀光 canvas 的 clear/draw。
- 自適應：每 2.4 秒量 FPS；<52 降到 0.65，仍不足再降到 0.55，並關閉即時陰影。

實測（Intel Iris Xe / ANGLE D3D11 / Chrome headless，1600×900）：

| 場景 | 之前 | 現在 |
|---|---:|---:|
| 開場站立城市 | ~28 FPS | **~60 FPS** |
| 外環串流到 77 棟建築 + 路人 | — | **~60 FPS** |
| 連續切 9 刀（含塵土、崩塌、碎石） | ~16 FPS | **~38–48 FPS** |
| Draw calls（開場 / 77 棟） | 425 | **~183 / ~194** |

> 外環建築以 chunk 串流，超過 340m 會卸載，因此可以一直往前走；目前上限 220 棟同時存在。

> 數字會因裝置而異；破壞瞬間有大量 additive 塵土與衝擊波，短暫掉幀是正常的，特效熄滅後會回升。`?quality=high` 會回到即時陰影與 1.35 DPR；`?quality=low` 再降一階；`?aa=0` 關閉 MSAA。

- 切割次數越多，fragment 越多；「無限」是邏輯上不設上限，實際仍受裝置效能限制。

---

## 除錯 API

```js
__game.stats()                       // { cuts, fragments, pieces, buildingsHit }
__game.cast('straight' | 'vertical' | 'diagonal')
__game.lookAt(x, y, z)
__game.teleport(x, z)
__game.reset()
__game.menu()
```

`?auto=1` 跳過開場；`?quality=high` 開啟即時陰影與高解析度；`?quality=low` 強制低畫質；`?aa=0` 關閉 MSAA。

---

## 測試

```powershell
python tests/cut_test.py       # 單刀三方向、同棟重複切割、回主畫面
python tests/new_smoke.py      # 載入、第一次切割
python tests/menu_test.py      # 暫停 → 主畫面 → 重新開始
python tests/audio_test.py     # Web Audio
python tests/pause_reset.py    # 指標鎖定 / 暫停 / R 重置
python tests/capture_tablet.py # 平板 UI + 觸控劃斬
```

伺服器需先在專案根目錄啟動。

---

## 限制

- 掉落中的 dynamic fragment 也可以再被切，但在高速旋轉時命中判定會比較苛刻。
- 切面 cap 使用 convex hull 截面；非常小的碎片可能出現毫米級外伸。
- 手機震動在 iOS Safari 無效，改用鏡頭震動與刀光回饋。
- 尚未接上相機手勢（MediaPipe Hands）；目前「real gesture」是滑鼠/觸控的真實軌跡。
- 手機極多次切割後 fragment 數量會拖慢幀數。

---

## 授權

原型程式碼可自由修改；Three.js、cannon-es 與 addons 依 MIT 授權使用。
