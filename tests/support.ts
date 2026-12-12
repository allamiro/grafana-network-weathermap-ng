import { test as base, expect } from '@grafana/plugin-e2e';

// The suite's `test`: plugin-e2e's, with its `page` handed over on a blank
// document instead of Grafana's start page (#558).
//
// plugin-e2e's page fixture opens "/" and hands the page over at the load
// event, while Grafana is still fetching the start page's route code. When a
// test navigates away at that moment, Firefox and WebKit report the cancelled
// fetch as a failed chunk load (Chromium doesn't), and Grafana's route error
// boundary answers a ChunkLoadError by sending the page to
// "?chunkNotFound=true". That navigation replaces the test's own, which then
// fails: "interrupted by another navigation" in WebKit, NS_BINDING_ABORTED in
// Firefox. Waiting for the network to go quiet is not enough on a busy
// machine, where Grafana can request more code after a quiet spell.
//
// Leaving for about:blank can be replaced the same way, but only once: the
// page it lands on already has chunkNotFound in its URL, and Grafana never
// redirects such a page again. A blank page has no requests to cancel, so
// every navigation a test then makes starts clean.
export const test = base.extend({
  page: async ({ page }, use) => {
    for (let attempt = 1; ; attempt++) {
      try {
        await page.goto('about:blank');
        break;
      } catch (e) {
        if (attempt === 3) {
          throw e;
        }
      }
    }
    await use(page);
  },
});

export { expect };
