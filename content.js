// Runs in the page context via chrome.scripting.executeScript({ files: ['content.js'] }).
// The IIFE return value is surfaced as the executeScript result.
(function collectLinks() {
  const seen = new Set();
  const links = [];

  document.querySelectorAll('a[href]').forEach(anchor => {
    // anchor.href is already resolved to an absolute URL by the browser
    const href = anchor.href;
    if (!href || seen.has(href)) return;

    try {
      const { protocol } = new URL(href);
      if (protocol !== 'http:' && protocol !== 'https:') return;
    } catch {
      return;
    }

    seen.add(href);
    const raw  = (anchor.innerText || anchor.textContent || '').trim().replace(/\s+/g, ' ');
    const text = raw.length > 80 ? raw.slice(0, 80) + '…' : raw;
    links.push({ url: href, text });
  });

  return links;
}());
