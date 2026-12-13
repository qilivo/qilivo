// The owner supplies the public Patreon page at build time. Never forward tracking parameters.
export function patreonProfile(value) {
  if (!value?.trim()) return null;
  const url=new URL(value.trim());
  if (url.protocol!=='https:' || !['www.patreon.com','patreon.com'].includes(url.hostname) || url.port || url.username || url.password)
    throw Error('PUBLIC_PATREON_URL must point to the project’s HTTPS Patreon profile.');
  const path=url.pathname.replace(/\/+$/,'');
  if (path==='/user' && /^\d+$/.test(url.searchParams.get('u') || ''))
    return 'https://www.patreon.com/user?u='+url.searchParams.get('u');
  if (!path || path==='/user') throw Error('Set PUBLIC_PATREON_URL to a creator page.');
  return 'https://www.patreon.com'+path;
}

// Emit only the state change. Values, files and clipboard contents stay in the tool.
export function reportToolResult(tool) {
  tool.dispatchEvent(new Event('qilivo:result-ready', {bubbles:true}));
}

export function clearToolResult(tool) {
  tool.dispatchEvent(new Event('qilivo:result-cleared', {bubbles:true}));
}

export function showSupportAfterDownload(panel, prompt, once = true) {
  function onClick(event) {
    const link=event.target.closest?.('a[download]');
    if (event.defaultPrevented || !link || !panel.contains(link) || !/^(blob:|data:)/i.test(link.href)) return;
    prompt.hidden=false;
    if (once) panel.removeEventListener('click',onClick);
  }
  panel.addEventListener('click',onClick);
}

export function wireResultSupport(panel, prompt) {
  prompt.hidden = true;
  showSupportAfterDownload(panel, prompt, false);
  panel.addEventListener('qilivo:result-ready', () => { prompt.hidden = false; });
  panel.addEventListener('qilivo:result-cleared', () => { prompt.hidden = true; });
}

