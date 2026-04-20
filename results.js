// ─── State ────────────────────────────────────────────────────────────────────

let currentState     = null;
let filterBroken     = false;
let highlightsActive = false;

// ─── Boot ─────────────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
  attachControls();
  chrome.storage.local.get('scanState', ({ scanState }) => {
    if (scanState) {
      currentState = scanState;
      render(scanState);
    } else {
      showNoState();
    }
  });
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.scanState) return;
  currentState = changes.scanState.newValue;
  render(currentState);
});

// ─── Control wiring ───────────────────────────────────────────────────────────

function attachControls() {
  document.getElementById('filterBroken').addEventListener('change', (e) => {
    filterBroken = e.target.checked;
    if (currentState) render(currentState);
  });

  document.getElementById('highlightBtn').addEventListener('click', toggleHighlights);
  document.getElementById('copyBtn').addEventListener('click', copyVisible);
  document.getElementById('exportBtn').addEventListener('click', exportCSV);
  document.getElementById('rescanBtn').addEventListener('click', rescan);
}

// ─── Render ───────────────────────────────────────────────────────────────────

function render(state) {
  const { status, pageUrl, pageTitle, total, checked, results = [] } = state;
  const scanning = status === 'scanning';

  // Page meta
  document.title = `Deadlink Detective — ${pageTitle || pageUrl}`;
  const titleEl  = document.getElementById('pageTitle');
  const urlEl    = document.getElementById('pageUrl');
  titleEl.textContent = pageTitle || '';
  urlEl.textContent   = pageUrl;
  urlEl.href          = pageUrl;

  // Progress bar
  const card = document.getElementById('progressCard');
  if (scanning) {
    card.style.display = 'block';
    const pct = total > 0 ? Math.round((checked / total) * 100) : 0;
    document.getElementById('progressFill').style.width  = pct + '%';
    document.getElementById('progressLabel').textContent =
      `Checking… ${checked} of ${total} (${pct}%)`;
  } else {
    card.style.display = 'none';
  }

  // Reset highlight button state whenever a fresh scan starts
  if (scanning) {
    highlightsActive = false;
    const hBtn = document.getElementById('highlightBtn');
    hBtn.textContent = 'Highlight on page';
    hBtn.classList.remove('btn-danger');
  }

  // Button states
  const hasResults  = results.length > 0;
  const brokenCount = results.filter(r => r.category === 'broken').length;
  document.getElementById('highlightBtn').disabled = scanning || brokenCount === 0 || !state.tabId;
  document.getElementById('copyBtn').disabled      = !hasResults;
  document.getElementById('exportBtn').disabled    = !hasResults;
  document.getElementById('rescanBtn').disabled    = scanning;

  // Stats
  const working   = results.filter(r => r.category === 'working');
  const redirects = results.filter(r => r.category === 'redirect');
  const broken    = results.filter(r => r.category === 'broken');
  const okCount   = working.length + redirects.length;

  document.getElementById('summary').innerHTML =
    `<span class="s-ok">${okCount} Working</span>` +
    `<span class="summary-sep">·</span>` +
    `<span class="s-broken">${broken.length} Broken</span>` +
    `<span class="summary-sep">·</span>` +
    `<span class="s-redirect">${redirects.length} Redirect${redirects.length !== 1 ? 's' : ''}</span>`;

  // Results body
  const body = document.getElementById('resultsBody');

  if (results.length === 0) {
    body.innerHTML = `<div class="empty-state">${scanning ? 'Scanning links…' : 'No results.'}</div>`;
    return;
  }

  let html = '';

  if (!filterBroken) {
    // Working section — 2xx and 3xx grouped together; redirects get a tag
    const okList = [...working, ...redirects].sort(byUrl);
    if (okList.length > 0) {
      html += buildSection('ok', '✅ Working', okList.length, okList.map(renderRow).join(''));
    }
  }

  // Broken section — always shown
  if (broken.length > 0) {
    const brokenList = [...broken].sort(byUrl);
    html += buildSection('broken', '❌ Broken', brokenList.length, brokenList.map(renderRow).join(''));
  } else if (filterBroken) {
    html += `<div class="empty-state">No broken links found.</div>`;
  }

  body.innerHTML = html;
}

function buildSection(cls, label, count, rows) {
  return `<div class="section">
    <div class="section-hd ${cls}">
      ${label}
      <span class="section-count">${count}</span>
    </div>
    ${rows}
  </div>`;
}

function renderRow(r) {
  const badgeClass = r.category === 'working'  ? 'badge-ok'
                   : r.category === 'redirect' ? 'badge-redirect'
                   : 'badge-broken';

  const codeLabel   = r.error ? r.error : String(r.code);
  const redirectTag = r.category === 'redirect'
    ? `<span class="redirect-tag">⚠️ Redirect</span>` : '';
  const textLabel   = r.text
    ? `<span class="link-text" title="${esc(r.text)}">${esc(r.text)}</span>` : '';

  return `<div class="link-row" data-url="${esc(r.url)}" data-category="${r.category}">
    <span class="badge ${badgeClass}">${esc(codeLabel)}</span>
    ${textLabel}
    <a class="link-href" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer"
       title="${esc(r.url)}">${esc(r.url)}</a>
    ${redirectTag}
  </div>`;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function byUrl(a, b) { return String(a.url).localeCompare(String(b.url)); }

function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showNoState() {
  document.getElementById('resultsBody').innerHTML = `
    <div class="no-scan-state">
      <p>No scan data found.</p>
      <p>Click the Deadlink Detective extension icon on any page to start a scan.</p>
    </div>`;
}

function copyVisible() {
  // Only the rows currently rendered in the DOM are "visible".
  const rows = document.querySelectorAll('.link-row');
  const text = Array.from(rows).map(r => r.dataset.url).join('\n');

  navigator.clipboard.writeText(text).then(() => {
    const btn = document.getElementById('copyBtn');
    const original = btn.textContent;
    btn.textContent = 'Copied!';
    setTimeout(() => { btn.textContent = original; }, 2000);
  }).catch(() => {
    alert('Could not access clipboard.');
  });
}

// ─── Highlight on page ────────────────────────────────────────────────────────

async function toggleHighlights() {
  if (!currentState?.tabId) return;
  const btn = document.getElementById('highlightBtn');

  if (highlightsActive) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: currentState.tabId },
        func: () => {
          document.querySelectorAll('.__dd_broken').forEach(a => a.classList.remove('__dd_broken'));
          const s = document.getElementById('__dd_style');
          if (s) s.remove();
        },
      });
    } catch { /* tab may be gone */ }
    highlightsActive = false;
    btn.textContent = 'Highlight on page';
    btn.classList.remove('btn-danger');
  } else {
    const brokenUrls = (currentState.results ?? [])
      .filter(r => r.category === 'broken')
      .map(r => r.url);

    if (!brokenUrls.length) return;

    try {
      await chrome.scripting.executeScript({
        target: { tabId: currentState.tabId },
        func: (urls) => {
          if (!document.getElementById('__dd_style')) {
            const s = document.createElement('style');
            s.id = '__dd_style';
            s.textContent =
              '.__dd_broken{outline:3px solid #dc2626!important;' +
              'outline-offset:2px!important;background:rgba(220,38,38,.13)!important;' +
              'border-radius:2px!important}';
            document.head.appendChild(s);
          }
          const set = new Set(urls);
          document.querySelectorAll('a[href]').forEach(a => {
            if (set.has(a.href)) a.classList.add('__dd_broken');
          });
        },
        args: [brokenUrls],
      });
      highlightsActive = true;
      btn.textContent = 'Clear highlights';
      btn.classList.add('btn-danger');
    } catch {
      alert('Could not access the original tab. It may have been closed or navigated away.');
    }
  }
}

// ─── Actions ──────────────────────────────────────────────────────────────────

function exportCSV() {
  if (!currentState) return;

  const rows = [['URL', 'Anchor Text', 'Status Code', 'Type']];
  for (const r of currentState.results ?? []) {
    const code = r.error ? r.error : String(r.code);
    const type = r.category.charAt(0).toUpperCase() + r.category.slice(1);
    rows.push([r.url, r.text ?? '', code, type]);
  }

  const csv = rows
    .map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))
    .join('\r\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href     = url;
  link.download = `deadlinks-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function rescan() {
  if (!currentState?.links?.length) return;
  chrome.runtime.sendMessage({
    type: 'RESCAN',
    payload: {
      links:     currentState.links,
      pageUrl:   currentState.pageUrl,
      pageTitle: currentState.pageTitle,
      tabId:     currentState.tabId,
    },
  });
}
