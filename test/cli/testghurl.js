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
  // Octokat pastes the branch into the ref path unescaped, and URL
  // normalization turns backslashes into '/' (e.g. ..\..\..\user -> /user)
  it('rejects traversal and metacharacters in branch and subtree paths', function() {
    for (var bad of ['..', '.', '..\\..\\..\\user', 'main%2F..', 'main?x=1', 'main#x', 'main\\x', 'a b', 'main//x']) {
      assert.strictEqual(services.parseGithubURL('https://github.com/u/r/tree/' + bad), null, 'branch ' + bad);
    }
    for (var badPath of ['../x', 'a/../b', 'a\\b', 'a//b', 'a/./b']) {
      assert.strictEqual(services.parseGithubURL('https://github.com/u/r/tree/main/' + badPath), null, 'subtree ' + badPath);
    }
    var p = services.parseGithubURL('https://github.com/u/r/tree/feature/Sub');
    assert.strictEqual(p.branch, 'feature');
    assert.strictEqual(p.subtreepath, 'Sub');
    p = services.parseGithubURL('https://github.com/u/r/tree/v1.2_3-rc');
    assert.strictEqual(p.branch, 'v1.2_3-rc');
    // trailing slashes are ignored
    assert.strictEqual(services.parseGithubURL('https://github.com/u/r/tree/main/sub/').subtreepath, 'sub');
    assert.strictEqual(services.parseGithubURL('https://github.com/u/r/tree/main/').subtreepath, '');
    // a bare /tree URL has no branch; the import fetches the default branch
    p = services.parseGithubURL('https://github.com/u/r/tree');
    assert.strictEqual(p.branch, undefined);
  });
  it('validates branch names before requesting refs', function() {
    assert.ok(services.isValidGithubBranch('main'));
    assert.ok(services.isValidGithubBranch('release/1.0'));
    for (var bad of ['', '.', '..', '..\\..\\user', 'main?x=1', 'main#x', 'main%2F..', 'a b', 'a//b']) {
      assert.ok(!services.isValidGithubBranch(bad), bad);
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

// pushes are diffed locally so nothing is uploaded before the user confirms;
// these SHAs come from `git hash-object`
describe('gitBlobSHA', function() {
  it('matches git hash-object for text, UTF-8 and binary', async function() {
    assert.strictEqual(await services.gitBlobSHA('hello world'), '95d09f2b10159347eece71399a7e2e907ea3df4f');
    assert.strictEqual(await services.gitBlobSHA(''), 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391');
    assert.strictEqual(await services.gitBlobSHA('café\n'), '572eb43fe8e34fb87d01c69e01151ff696022924');
    assert.strictEqual(await services.gitBlobSHA(new Uint8Array([0, 1, 2, 255])), 'f971a5e28b6c4cb237ca3c7349e33bb600dbc907');
  });
});

describe('diffFilesAgainstTree', function() {
  var tree = [
    { path: 'main.c', type: 'blob', sha: '95d09f2b10159347eece71399a7e2e907ea3df4f' },
    { path: 'bin', type: 'tree', sha: 'aaaa' },
    { path: 'bin/main.rom', type: 'blob', sha: 'f971a5e28b6c4cb237ca3c7349e33bb600dbc907' },
  ];
  it('skips unchanged files, including in subdirectories', async function() {
    var changes = await services.diffFilesAgainstTree([
      { path: 'main.c', data: 'hello world' },
      { path: 'bin/main.rom', data: new Uint8Array([0, 1, 2, 255]) },
    ], tree);
    assert.deepStrictEqual(changes, []);
  });
  it('reports modified and added files', async function() {
    var changes = await services.diffFilesAgainstTree([
      { path: 'main.c', data: 'hello world!' },
      { path: 'new.h', data: '' },
      { path: 'bin', data: 'x' }, // a tree entry isn't a file
    ], tree);
    assert.deepStrictEqual(changes.map((c) => c.file.path + ':' + c.status), ['main.c:modified', 'new.h:added', 'bin:added']);
  });
});
