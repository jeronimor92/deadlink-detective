const RESULTS_URL = chrome.runtime.getURL('results.html');
const CONCURRENCY = 6;
const TIMEOUT_MS = 12000;

// ─── Message router ───────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'START_SCAN') runScan(msg.payload, true);
  if (msg.type === 'RESCAN')     runScan(msg.payload, false);
});

// ─── Main scan orchestrator ───────────────────────────────────────────────────

async function runScan({ links, pageUrl, pageTitle, tabId }, openTab) {
  const startTime = Date.now();

  // Write initial state immediately so the results tab can show a loading UI.
  await chrome.storage.local.set({
    scanState: {
      status: 'scanning',
      pageUrl,
      pageTitle,
      tabId,       // kept so results.html can inject highlights
      total: links.length,
      checked: 0,
      results: [],
      links,       // kept for re-scan
      startTime,
    },
  });

  if (openTab) {
    chrome.tabs.create({ url: RESULTS_URL });
  }

  // Shared cursor — safe because JS is single-threaded; workers only yield at await.
  let cursor = 0;
  let checked = 0;
  const results = new Array(links.length);

  async function worker() {
    while (cursor < links.length) {
      const i = cursor++;
      results[i] = await checkUrl(links[i]);
      checked++;

      await chrome.storage.local.set({
        scanState: {
          status: checked === links.length ? 'complete' : 'scanning',
          pageUrl,
          pageTitle,
          tabId,
          total: links.length,
          checked,
          results: Array.from(results).filter(Boolean),
          links,
          startTime,
        },
      });
    }
  }

  const poolSize = Math.min(CONCURRENCY, links.length);
  await Promise.all(Array.from({ length: poolSize }, worker));
}

// ─── URL checker ──────────────────────────────────────────────────────────────

async function checkUrl(link) {
  // Accepts either a {url, text} object (new format) or a plain string (legacy).
  const url  = link && typeof link === 'object' ? String(link.url)  : String(link);
  const text = link && typeof link === 'object' ? String(link.text ?? '') : '';

  try {
    // Prefer HEAD to avoid downloading large bodies.
    let res = await timedFetch(url, { method: 'HEAD', redirect: 'manual', cache: 'no-store' });

    // opaqueredirect means the server issued a 3xx before fetch could follow it.
    if (res.type === 'opaqueredirect') {
      return { url, text, code: 301, category: 'redirect' };
    }

    // Some servers reject HEAD; fall back to GET.
    if (res.status === 405 || res.status === 501) {
      res = await timedFetch(url, { method: 'GET', redirect: 'manual', cache: 'no-store' });
      if (res.type === 'opaqueredirect') {
        return { url, text, code: 301, category: 'redirect' };
      }
    }

    return { ...classify(url, res.status), text };
  } catch (err) {
    return {
      url,
      text,
      code: 0,
      error: err.name === 'AbortError' ? 'Timeout' : 'Unreachable',
      category: 'broken',
    };
  }
}

async function timedFetch(url, options) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: ac.signal });
  } finally {
    clearTimeout(timer);
  }
}

function classify(url, code) {
  if (code >= 200 && code < 300) return { url, code, category: 'working' };
  if (code >= 300 && code < 400) return { url, code, category: 'redirect' };
  return { url, code, category: 'broken' };
}
