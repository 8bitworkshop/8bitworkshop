var assert = require('assert');
var services = require('gen/ide/services.js');

describe('parseGithubURL', function() {
  it('parses repo, tree and subtree URLs', function() {
    var p = services.parseGithubURL('https://github.com/some-user/my.repo_1');
    assert.strictEqual(p.user, 'some-user');
    assert.strictEqual(p.repo, 'my.repo_1');
    assert.strictEqual(p.repopath, 'some-user/my.repo_1');
    p = services.parseGithubURL('https://github.com/u/r/tree/main/sub');
    assert.strictEqual(p.branch, 'main');
    assert.strictEqual(p.subtreepath, 'sub');
  });
  it('rejects non-GitHub and malformed URLs', function() {
    assert.strictEqual(services.parseGithubURL('http://github.com/u/r'), null);
    assert.strictEqual(services.parseGithubURL('https://gitlab.com/u/r'), null);
    assert.strictEqual(services.parseGithubURL('https:x/github.com/u/r'), null);
    assert.strictEqual(services.parseGithubURL('https://github.com/u'), null);
    assert.strictEqual(services.parseGithubURL('https://github.com/u/r/blob/main/x'), null);
    assert.strictEqual(services.parseGithubURL(''), null);
    assert.strictEqual(services.parseGithubURL(undefined), null);
  });
  // Octokat puts these into API paths unescaped, so they could redirect
  // token-bearing requests to other endpoints
  it('rejects path traversal and URL metacharacters in names', function() {
    for (var bad of ['..', '.', 'r?x=1', 'r#x', 'r%2F..', 'r x', 'r\\x', '']) {
      assert.strictEqual(services.parseGithubURL('https://github.com/u/' + bad), null, 'repo ' + bad);
      assert.strictEqual(services.parseGithubURL('https://github.com/' + bad + '/r'), null, 'user ' + bad);
    }
  });
});

describe('githubImportNeedsConfirm', function() {
  var url = 'https://github.com/u/r';
  it('asks before importing a repo not imported yet', function() {
    assert.ok(services.githubImportNeedsConfirm(url, {}));
  });
  it('does not ask for a repo already imported (import asks to replace)', function() {
    assert.ok(!services.githubImportNeedsConfirm(url, { 'u/r': { url: url, platform_id: 'vcs' } }));
  });
  it('does not ask for an invalid URL (import reports the error)', function() {
    assert.ok(!services.githubImportNeedsConfirm('https://github.com/../x', {}));
  });
});
