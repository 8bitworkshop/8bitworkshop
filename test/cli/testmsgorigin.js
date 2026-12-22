var assert = require('assert');
var util = require('gen/common/util.js');

// player.html's postMessage API must not run code sent by other sites
describe('isSameOriginMessage', function() {
  var self = 'https://8bitworkshop.com';
  it('accepts our own origin', function() {
    assert.ok(util.isSameOriginMessage(self, self));
  });
  it('rejects other origins', function() {
    assert.ok(!util.isSameOriginMessage('https://evil.example', self));
    assert.ok(!util.isSameOriginMessage('http://8bitworkshop.com', self));
    assert.ok(!util.isSameOriginMessage('https://8bitworkshop.com.evil.example', self));
  });
  it('rejects opaque and missing origins', function() {
    // sandboxed iframes and file:// both report "null", so it must never match
    assert.ok(!util.isSameOriginMessage('null', 'null'));
    assert.ok(!util.isSameOriginMessage('', ''));
    assert.ok(!util.isSameOriginMessage(undefined, self));
  });
});

// recordVideo sends the GIF back to any embedder, but only same-origin
// pages may ask for a filename (which starts a download)
describe('canSaveRecording', function() {
  var self = 'https://8bitworkshop.com';
  it('allows only same-origin recordings with a filename', function() {
    assert.ok(util.canSaveRecording(self, 'out.gif', self));
    assert.ok(!util.canSaveRecording('https://evil.example', 'out.gif', self));
    assert.ok(!util.canSaveRecording('null', 'out.gif', 'null'));
    assert.ok(!util.canSaveRecording(self, '', self));
    assert.ok(!util.canSaveRecording(undefined, 'out.gif', self));
  });
});

// alerts show plain text, so URLs and filenames from imported repos can't inject HTML
describe('plainTextToHTML', function() {
  it('escapes HTML and keeps line breaks', function() {
    assert.strictEqual(util.plainTextToHTML('<a href="x">hi</a> & bye\n\nok'),
      '&lt;a href="x"&gt;hi&lt;/a&gt; &amp; bye<br><br>ok');
    assert.strictEqual(util.plainTextToHTML(undefined), 'undefined');
  });
});
