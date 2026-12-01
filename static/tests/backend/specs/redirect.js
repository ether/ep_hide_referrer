'use strict';

const assert = require('assert').strict;
const common = require('ep_etherpad-lite/tests/backend/common');

let agent;

describe(__filename, function () {
  before(async function () {
    agent = await common.init();
  });

  describe('GET /redirect', function () {
    it('serves the redirect template (regression for #80: no double-decode)', async function () {
      const res = await agent.get('/redirect').expect(200).expect('Content-Type', /html/);
      const html = res.text;
      // The fix removes unescape() and decodes exactly once. If somebody
      // re-introduces unescape() or a second decodeURIComponent(), we want
      // the test to fail before users hit broken Google Maps Plus Code URLs
      // again.
      assert(!/\bunescape\s*\(/.test(html), 'redirect template must not use unescape()');
      const decodeCount = (html.match(/decodeURIComponent\s*\(/g) || []).length;
      assert.equal(decodeCount, 1,
          `redirect template must call decodeURIComponent exactly once (found ${decodeCount})`);
    });
  });

  describe('encode/decode round-trip', function () {
    // The plugin's static/js/index.js wraps the target href with
    // encodeURIComponent and the redirect template decodes once. This test
    // pins down the property the fix relies on: round-tripping must be
    // lossless for URLs containing percent-encoded characters that would
    // otherwise be reinterpreted by a second decode pass.
    const cases = [
      // Issue #80 — Google Maps Plus Code (the original bug report).
      'https://www.google.com/maps/place/G98H%2BG38%20Berlin%2C%20Deutschland',
      // Common URL forms with reserved chars.
      'https://example.com/path?q=a%20b&x=1%2B2',
      'https://example.com/path/with%2Fslash',
      'mailto:user@example.com?subject=Hello%20World',
    ];
    for (const url of cases) {
      it(`preserves: ${url}`, async function () {
        const round = decodeURIComponent(encodeURIComponent(url));
        assert.equal(round, url);
      });
    }
  });

  describe('scheme allow-list (no clickable javascript: links)', function () {
    // Run the template's inline script against a minimal DOM stub so the
    // check is exercised without a browser.
    const vm = require('vm');
    let script;

    before(async function () {
      const res = await agent.get('/redirect').expect(200);
      script = res.text.match(/<script type="text\/javascript">([\s\S]*?)<\/script>/)[1];
    });

    const render = (target) => {
      const mk = (tag) => ({tag, children: [], href: null,
        appendChild(c) { this.children.push(c); }, append(c) { this.children.push(c); }});
      const content = mk('div');
      const anchors = [];
      const document = {
        getElementById: () => content,
        createElement: (tag) => {
          const el = mk(tag);
          if (tag === 'a') anchors.push(el);
          return el;
        },
        createTextNode: (text) => ({text}),
      };
      const window = {};
      vm.runInNewContext(script, {
        window, document, URL, decodeURIComponent,
        location: {hash: `#${encodeURIComponent(target)}`},
      });
      window.redir_onload();
      return {anchors, html: content.innerHTML};
    };

    /* eslint-disable no-script-url */
    for (const target of [
      'javascript:alert(1)//mailto:',
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)//https://example.com/',
      ' javascript:alert(1)//about:',
      'data:text/html,<script>alert(1)</script>//geo:',
      'vbscript:msgbox(1)//ftp://x',
      'not a url',
    ]) {
      /* eslint-enable no-script-url */
      it(`does not create a link for ${JSON.stringify(target)}`, async function () {
        const {anchors, html} = render(target);
        assert.equal(anchors.length, 0);
        assert(/Unknown URI scheme/.test(html));
      });
    }

    for (const target of [
      'https://www.google.com/maps/place/G98H%2BG38%20Berlin%2C%20Deutschland',
      'http://example.com/',
      'ftp://example.com/file',
      'mailto:user@example.com?subject=Hello%20World',
    ]) {
      it(`links ${target}`, async function () {
        const {anchors} = render(target);
        assert.equal(anchors.length, 1);
        assert.equal(anchors[0].href, new URL(target).href);
      });
    }
  });
});
