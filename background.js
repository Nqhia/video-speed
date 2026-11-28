// Service worker: chuyển tiếp lệnh giữa các frame trong cùng một tab
// và nhớ tốc độ đang dùng của từng tab (mất khi đóng trình duyệt).

const key = (tabId) => `tab_${tabId}`;

function broadcast(tabId, message) {
  // Không chỉ định frameId => gửi tới mọi frame của tab.
  chrome.tabs.sendMessage(tabId, message).catch(() => {
    // Tab không có content script (chrome://, Web Store, tab chưa reload...) - bỏ qua.
  });
}

async function toggleInActiveTab(tab) {
  if (!tab || tab.id == null) {
    [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  }
  if (tab && tab.id != null) broadcast(tab.id, { type: "vso-toggle" });
}

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === "toggle-overlay") toggleInActiveTab(tab);
});

chrome.action.onClicked.addListener((tab) => toggleInActiveTab(tab));

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const tabId = sender.tab && sender.tab.id;
  if (tabId == null || !msg) return;

  switch (msg.type) {
    case "vso-request-toggle":
      broadcast(tabId, { type: "vso-toggle" });
      break;

    case "vso-set":
      // speed === null nghĩa là reset: trả quyền điều khiển lại cho trang.
      if (msg.speed == null) chrome.storage.session.remove(key(tabId));
      else chrome.storage.session.set({ [key(tabId)]: msg.speed });
      broadcast(tabId, { type: "vso-speed", speed: msg.speed });
      break;

    case "vso-get":
      chrome.storage.session.get(key(tabId)).then((data) => {
        sendResponse({ speed: data[key(tabId)] ?? null });
      });
      return true; // trả lời bất đồng bộ
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.session.remove(key(tabId));
});
