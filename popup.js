const btn = document.getElementById('scanBtn');
const statusEl = document.getElementById('status');

function setStatus(msg, isError = false) {
  statusEl.textContent = msg;
  statusEl.className = isError ? 'error' : '';
}

btn.addEventListener('click', async () => {
  btn.disabled = true;
  setStatus('Collecting links…');

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    if (!tab || !tab.url) {
      setStatus('No active tab found.', true);
      btn.disabled = false;
      return;
    }

    const blocked = ['chrome://', 'chrome-extension://', 'edge://', 'about:', 'data:'];
    if (blocked.some(prefix => tab.url.startsWith(prefix))) {
      setStatus('Cannot scan browser internal pages.', true);
      btn.disabled = false;
      return;
    }

    const injected = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['content.js'],
    });

    const links = injected[0]?.result ?? [];

    if (links.length === 0) {
      setStatus('No scannable links found on this page.', true);
      btn.disabled = false;
      return;
    }

    setStatus(`Found ${links.length} link${links.length !== 1 ? 's' : ''}. Opening results…`);

    chrome.runtime.sendMessage({
      type: 'START_SCAN',
      payload: {
        links,
        pageUrl:   tab.url,
        pageTitle: tab.title || tab.url,
        tabId:     tab.id,
      },
    });

    setTimeout(() => window.close(), 900);
  } catch (err) {
    setStatus('Error: ' + err.message, true);
    btn.disabled = false;
  }
});
