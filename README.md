# Gmail 轉 Telegram 自動通知（Google Apps Script）

使用 **Google Apps Script** 搭配 **Telegram Bot API**，免架設伺服器、免維護主機，定期檢查 Gmail 符合條件的新郵件並自動將寄件者、主旨與內文摘要推播至 Telegram。

---

## 功能特色

* **免自建伺服器**：直接在 Google 雲端執行與排程，電腦關機或休眠也不影響。
* **防重複推播**：透過 `PropertiesService` 記錄已處理的郵件 ID，避免同一封信重複送出。
* **防順序錯亂**：由舊到新處理搜尋結果，並限制單次處理上限，避免短時間內大量推播洗版。
* **穩定純文字格式**：預設使用純文字發送並關閉網頁預覽，避免特殊符號導致 Telegram API 解析失敗。

---

## 一、Telegram Bot 建置與取得 Token / Chat ID

### 1. 建立 Telegram Bot 並取得 Bot Token

1. 在 Telegram 搜尋 `@BotFather` 並開啟官方對話。
2. 傳送 `/newbot`，依照指示依序輸入：
   * **機器人顯示名稱**（例如：`Gmail 通知小幫手`）
   * **機器人 username**（必須以 `bot` 結尾，例如：`my_gmail_alert_bot`）
3. 建立完成後，`BotFather` 會回傳一組 **Bot Token**（格式類似 `7123456789:AAHxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`），請妥善保存。
4. 點擊 `BotFather` 訊息中你剛建立的機器人連結，按 **Start**（或隨便傳送一句訊息，例如 `hi`）。**此步驟不可省略**，否則機器人無法主動發送訊息給你。

### 2. 取得 Chat ID

可先嘗試在 Telegram 搜尋 `@userinfobot` 並按 **Start**，查看回傳資料中的 `Id` 數字（例如 `123456789`）。

### 3. 例外情形：使用瀏覽器查詢 `getUpdates` 取得 Chat ID

若 `@userinfobot` 無回應、停機或無法順利取得數值，請改用 Telegram 官方 API 直接查詢：

1. 確認你已經對**自己建立的機器人**按過 **Start** 且至少傳送過一則訊息。
2. 在瀏覽器網址列輸入以下網址（將 `<你的_BOT_TOKEN>` 替換為實際 Token，保留前面的 `bot` 字樣）：

   ```text
   https://api.telegram.org/bot<你的_BOT_TOKEN>/getUpdates
   ```

3. 在回傳的 JSON 內容中尋找 `"chat":{"id":` 後方的數字，即為你的 `CHAT_ID`：

   ```json
   "chat":{"id":9876xxxxx,"first_name":"YourName","type":"private"}
   ```

> **若看到 `"result":[]`**：代表機器人尚未收到你的訊息。請回到與機器人的聊天室再傳送一則測試訊息，隨後重新整理瀏覽器頁面即可看到 `id`。

---

## 二、建立 Google Apps Script 專案

1. 前往 [Google Apps Script](https://script.google.com/)，登入你的 Google 帳號。
2. 點選左上角 **新專案**，並將上方預設的「未命名專案」重新命名（例如 `Gmail 轉 Telegram`）。
3. 清空編輯器原本的預設程式碼，貼上以下程式碼，並替換 `BOT_TOKEN` 與 `CHAT_ID`：

```javascript
const BOT_TOKEN = '貼上你的_BOT_TOKEN';
const CHAT_ID = '貼上你的_CHAT_ID';

// Gmail 搜尋條件：預設只抓未讀信件
const GMAIL_QUERY = 'is:unread';
// 每次最多處理幾封信件（執行緒）
const MAX_THREADS = 10;
// 內文最多顯示字元數（Telegram 單則訊息上限 4096 字元）
const MAX_BODY_CHARS = 2000;
// 轉傳後是否同時將 Gmail 信件標記為已讀
const MARK_AS_READ = false;

function forwardGmailToTelegram() {
  if (!BOT_TOKEN || BOT_TOKEN.includes('貼上你的') || !CHAT_ID || CHAT_ID.includes('貼上你的')) {
    throw new Error('請先設定正確的 BOT_TOKEN 與 CHAT_ID');
  }

  const threads = GmailApp.search(GMAIL_QUERY, 0, MAX_THREADS);
  if (threads.length === 0) {
    Logger.log('沒有符合條件的新郵件。');
    return;
  }

  const props = PropertiesService.getScriptProperties();

  // 從舊到新處理，維持通知時間順序
  for (let i = threads.length - 1; i >= 0; i--) {
    const messages = threads[i].getMessages();
    const lastMessage = messages[messages.length - 1];
    const msgId = lastMessage.getId();

    if (props.getProperty(msgId)) {
      continue;
    }

    const from = lastMessage.getFrom() || '(未知寄件者)';
    const subject = lastMessage.getSubject() || '(無主旨)';
    const dateStr = Utilities.formatDate(
      lastMessage.getDate(),
      Session.getScriptTimeZone(),
      'yyyy-MM-dd HH:mm'
    );

    const rawBody = lastMessage.getPlainBody().trim() || '(無純文字內文)';
    const bodyPreview =
      rawBody.length > MAX_BODY_CHARS
        ? rawBody.slice(0, MAX_BODY_CHARS) + '\n...(內容過長已截斷)'
        : rawBody;

    const messageText =
      `📧 新郵件通知\n` +
      `時間：${dateStr}\n` +
      `寄件者：${from}\n` +
      `主旨：${subject}\n\n` +
      `${bodyPreview}`;

    const sent = sendTelegramMessage(messageText);
    if (sent) {
      props.setProperty(msgId, '1');
      if (MARK_AS_READ) {
        lastMessage.markRead();
      }
      Logger.log(`已轉傳：${subject}`);
    }
  }
}

function sendTelegramMessage(text) {
  const url = `https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`;
  const payload = {
    chat_id: CHAT_ID,
    text: text,
    disable_web_page_preview: true
  };

  const response = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });

  const code = response.getResponseCode();
  if (code !== 200) {
    Logger.log(`Telegram 發送失敗 (${code})：${response.getContentText()}`);
    return false;
  }
  return true;
}
```

4. 按下工具列的 **儲存** 圖示（或 `Ctrl + S` / `Cmd + S`）。
5. 確認上方函式選單為 `forwardGmailToTelegram`，點選 **執行** 完成首次權限授權：
   * 點選 **查看權限** → 選擇你的 Google 帳號。
   * 若出現「Google 尚未驗證這個應用程式」，點選 **進階** → **前往「Gmail 轉 Telegram」（不安全）** → **允許**。
6. 授權完成後再執行一次 `forwardGmailToTelegram`，檢查 Telegram 是否收到通知以及下方 **執行記錄** 是否正常。

---

## 三、設定自動化觸發條件

1. 在 Google Apps Script 左側選單點選 **觸發條件**（鬧鐘圖示）。
2. 點選右下角 **新增觸發條件**，設定如下：
   * **要執行的函式**：`forwardGmailToTelegram`
   * **要執行的部署**：`Head`
   * **事件來源**：`時間驅動`
   * **時間型觸發條件類型**：`分鐘計時器`
   * **分鐘間隔**：依需求選擇（例如 `每 5 分鐘`；若需更即時可選 `每 1 分鐘`，一般通知建議 `每 5 分鐘` 或 `每 15 分鐘`）
3. 點選 **儲存**。設定完成後，系統將在背景自動定時檢查並推播新郵件。

---

## 四、個人化設定與關鍵字篩選建議

你可以直接修改程式碼頂部的設定變數，依需求調整通知範圍與顯示方式：

### 1. 關鍵字、寄件者與標籤篩選（`GMAIL_QUERY`）

`GMAIL_QUERY` 支援 Gmail 搜尋語法，常見範例：

* **只轉傳特定寄件者**：
  ```javascript
  const GMAIL_QUERY = 'is:unread from:alerts@example.com';
  ```
* **只轉傳包含特定關鍵字（主旨或內文）**：
  ```javascript
  const GMAIL_QUERY = 'is:unread (驗證碼 OR 帳單 OR 繳費)';
  ```
* **只轉傳特定 Gmail 標籤**：
  ```javascript
  const GMAIL_QUERY = 'is:unread label:重要通知';
  ```
* **排除特定寄件者或廣告信**：
  ```javascript
  const GMAIL_QUERY = 'is:unread -from:newsletter@example.com -category:promotions';
  ```

### 2. 其他個人化參數

* **`MAX_THREADS`**：單次執行最多處理幾封信件（預設 `10`），避免一次累積大量未讀信時連續推播。
* **`MAX_BODY_CHARS`**：單則通知保留的內文長度上限（預設 `2000` 字元），可依閱讀習慣調大或調小。
* **`MARK_AS_READ`**：設為 `true` 時，成功轉傳後會順便將該封 Gmail 標記為已讀；維持 `false` 則保留原本的未讀狀態。
* **推播到群組或頻道**：將 `CHAT_ID` 改為群組或頻道的 Chat ID（通常為負數，例如 `-1001234567890`），並確保 Bot 已加入該群組或頻道且具備發送訊息權限。

---

## 注意事項

* **Google Apps Script 免費配額**：一般個人帳號單次執行最長 6 分鐘，每日時間驅動觸發器累計執行時間上限為 90 分鐘，一般郵件通知用量通常遠低於上限。