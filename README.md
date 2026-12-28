# 郊狼藍牙鬧鐘 2.2.0

使用支援 Web Bluetooth 的 Chromium 瀏覽器，從 HTTPS 或 localhost 開啟 Alarm.html。可在此目錄執行 `python -m http.server 8080 --bind 127.0.0.1`，再開啟 http://127.0.0.1:8080/Alarm.html 。不需要安裝前端套件。

先閱讀[郊狼安全須知](https://github.com/dungeonlab-open/dglab-bluetooth-protocol/blob/main/safety-notices/coyote.md)。只在清醒、能隨時停止時操作。停止鍵或 Esc 取消所有計時，藍牙失聯或頁面無回應時請直接關閉裝置電源。網頁無法保證裝置收到最後一次歸零。

單次提醒需保持前景，時間到須手動確認才開始十秒倒數。手動開始會取消已排程的提醒。切至背景取消提醒及輸出，重新連接不恢復先前設定。瀏覽器計時會受系統休眠影響。

- 2.1 修正啟動、停止、重連與寫入失敗處理，初始強度為零。
- 2.2 拆分 alarm.js、bluetooth.js、waves.js 和 app.js。使用[官方藍牙協定](https://github.com/dungeonlab-open/dglab-bluetooth-protocol/blob/main/coyote/v3/README.md)，並保留本地 Notyf 3.10.0。
- 執行 `node --test tests/alarm.test.cjs` 以模擬 GATT 與計時器，不需連接設備。
