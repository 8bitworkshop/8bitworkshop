var assert = require('assert');
var fs = require('fs');
var path = require('path');

// index.html and player.html ship a CSP <meta> so GitHub Pages (which cannot
// set response headers) enforces the same policy as scripts/serveit.py --csp.
var CSP = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'scripts', 'csp.json'), 'utf-8'));

// Directives that <meta> ignores and must not be relied on in the static pages.
var META_UNSUPPORTED = /^(frame-ancestors|report-uri|report-to|sandbox)(\s|$)/;
var META_RE = /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"\s*\/?>/i;

describe('Content Security Policy in HTML pages', function() {
  // const, not var: the it() callbacks run after this loop has finished
  for (const page of Object.keys(CSP)) {
    const html = fs.readFileSync(path.join(__dirname, '..', '..', page), 'utf-8');
    it(page + ' has a meta policy matching csp.json', function() {
      var m = META_RE.exec(html);
      assert.ok(m, 'missing meta CSP in ' + page);
      assert.strictEqual(m[1], CSP[page].join('; '));
      for (var directive of CSP[page]) {
        assert.ok(!META_UNSUPPORTED.test(directive), 'meta ignores ' + directive);
      }
    });
    it(page + ' loads no resources before the meta policy', function() {
      var m = META_RE.exec(html);
      assert.ok(m, 'missing meta CSP in ' + page);
      var before = html.substring(0, m.index);
      assert.ok(!/<(?:script|link|style|img|iframe)\b/i.test(before), 'resource before meta CSP');
    });
  }
});
