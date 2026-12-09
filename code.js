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
