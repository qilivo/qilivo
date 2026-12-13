import {setTimeout as delay} from 'node:timers/promises';

// Windows can suspend Chromium's network service during a long local crawl.
// Repeat navigation only for transport interruptions that have no HTTP response.
export async function navigateLocal(page,url,options,onRetry) {
  for (let attempt=0; ; attempt++) {
    try {
      return await page.goto(url,options);
    } catch (error) {
      const interrupted = /net::ERR_(NETWORK_IO_SUSPENDED|NETWORK_CHANGED|CONNECTION_RESET)\b/.test(error.message);
      if (!interrupted || attempt >= 3) throw error;
      onRetry?.();
      await page.bringToFront();
      await delay(500 * 2 ** attempt);
    }
  }
}
