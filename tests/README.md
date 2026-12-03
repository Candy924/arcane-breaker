# 測試 / 自動化

需要先啟動遊戲伺服器：

```powershell
python -m http.server 4173 --bind 127.0.0.1
```

再執行：

```powershell
pip install playwright
python tests/cut_test.py        # 三種手勢方向、同棟重複切割、回主畫面
python tests/new_smoke.py       # 載入、第一次切割
python tests/menu_test.py       # 暫停 → 主畫面 → 重新開始
python tests/audio_test.py      # Web Audio
python tests/pause_reset.py     # 指標鎖定 / 暫停 / R 重置
python tests/capture_tablet.py  # 平板 UI + 觸控劃斬
```

測試使用 Chrome headless + SwiftShader；沒有 GPU 的環境會比實機慢很多。
