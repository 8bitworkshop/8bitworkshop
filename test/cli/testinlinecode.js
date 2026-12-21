var assert = require('assert');
var fs = require('fs');
var path = require('path');

// Inline code that a Content Security Policy without 'unsafe-inline' blocks.
// Such code would fail silently once we add a policy, so don't let it back in.
const INLINE_CODE = [
  /<script(?![^>]*\ssrc=)[^>]*>/gi,          // <script> without src=
  /<[a-z][^>\n]*\son[a-z]+\s*=\s*["'\\]/gi,  // <tag onclick="...">
  /javascript:/gi,                          // href="javascript:..."
];

function findInlineCode(text) {
  text = text.replace(/<!--[^]*?-->/g, '');
  return INLINE_CODE.flatMap((re) => text.match(re) || []);
}

// .ts and .html files, since the IDE builds some HTML from strings
function sourceFiles(dir) {
  return fs.readdirSync(dir, { recursive: true })
    .filter((f) => /\.(ts|html)$/.test(f))
    .map((f) => path.join(dir, f));
}

describe('inline code in HTML', function() {
  it('is detected', function() {
    for (var bad of ['<script>x()</script>', '<script type="module">', '<a class="b" onclick="x()">',
      '<form onsubmit=\'return false\'>', '<a href="javascript:void(0)">']) {
      assert.strictEqual(findInlineCode(bad).length, 1, bad);
    }
    for (var ok of ['<script src="a.js" type="module"></script>', '<!-- <script>x()</script> -->', '<a href="#" data-on="x">']) {
      assert.deepStrictEqual(findInlineCode(ok), [], ok);
    }
  });
  for (let file of ['index.html', 'player.html', ...sourceFiles('src/ide')]) {
    it('is not in ' + file, function() {
      assert.deepStrictEqual(findInlineCode(fs.readFileSync(file, 'utf-8')), []);
    });
  }
});
