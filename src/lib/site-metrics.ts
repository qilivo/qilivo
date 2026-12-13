// No browser identifiers, storage, arbitrary strings, DOM content or query parameters.
type Action = 'pageview'|'tool-start'|'tool-success'|'tool-error'|'download'|'support-click'|'support-view'|'patreon'|'fourthwall';

function sourceCategory() {
  if (!document.referrer) return;
  try {
    const host = new URL(document.referrer).hostname.replace(/^www\./,'');
    if (host==='qilivo.com' || host.endsWith('.qilivo.com')) return;
    if (host==='gemini.google.com') return 'gemini';
    if (/^(?:[a-z]+\.)?google\.(?:[a-z]{2,3}|(?:com|co)\.[a-z]{2})$/.test(host)) return 'google';
    if (host==='bing.com' || host.endsWith('.bing.com')) return 'bing';
    if (host==='chatgpt.com' || host==='chat.openai.com') return 'chatgpt';
    if (host==='claude.ai') return 'claude';
    if (host==='perplexity.ai') return 'perplexity';
    // Recognise public launch sites only. Paths, user names and campaign
    // parameters stay out of the payload, including for unrecognised hosts.
    if (host==='producthunt.com') return 'producthunt';
    if (host==='alternativeto.net') return 'alternativeto';
    if (host==='news.ycombinator.com') return 'hackernews';
    if (host==='github.com') return 'github';
    return 'other';
  } catch { return; }
}

function start() {
  if (location.origin !== 'https://qilivo.com') return;
  const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonical) return;
  const url = new URL(canonical.href);
  const path = url.pathname;
  if (url.origin !== location.origin || !/^\/(?:[a-z0-9-]+\/){0,3}$/.test(path)) return;

  function metric(event: Action) {
    try {
      const source = event==='pageview' ? sourceCategory() : undefined;
      // Never block a download, a page transition, or the processing of a file.
      void fetch('/api/metrics', {
        method:'POST', mode:'same-origin', credentials:'omit', referrerPolicy:'no-referrer',
        cache:'no-store', redirect:'error', keepalive:true,
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({event, path, source}),
      }).catch(()=>{});
    } catch { /* Metrics are optional for the operation of every tool. */ }
  }
  metric('pageview');
  for (const action of ['tool-start','tool-success','tool-error'] as const) {
    window.addEventListener('qilivo:'+action, () => metric(action));
  }
  document.addEventListener('click',e=>{
    const a = e.target instanceof Element ? e.target.closest('a') : null;
    if (!a) return;
    if (a.hasAttribute('download') && a.closest('.tool-panel') && /^(blob:|data:)/i.test(a.href)) {
      if (!e.defaultPrevented) metric('download');
    } else if (a.matches('[data-give-monthly]')) metric('patreon');
    else if (a.matches('[data-give-once]')) metric('fourthwall');
    else if (a.origin===location.origin && /^\/(?:[a-z-]+\/)?support\/$/.test(a.pathname)) metric('support-click');
  });
  const prompt = document.querySelector('[data-result-support]');
  if (prompt && 'IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries=>{
      if (entries.some(x => x.isIntersecting && x.intersectionRatio >= 0.25)) {
        observer.disconnect();
        metric('support-view');
      }
    }, {threshold:0.25});
    observer.observe(prompt);
  }
}
start();
