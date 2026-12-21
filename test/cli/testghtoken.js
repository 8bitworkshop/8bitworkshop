var assert = require('assert');
var services = require('gen/ide/services.js');

// minimal stand-in for window.localStorage
function fakeStorage(init) {
  var m = Object.assign({}, init);
  return {
    getItem: (k) => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: (k) => { delete m[k]; },
    _map: m,
  };
}

// records cookie writes; reading returns the initial cookie string
function cookieDoc(initial) {
  var writes = [];
  var doc = {};
  Object.defineProperty(doc, 'cookie', {
    get: () => initial,
    set: (c) => { writes.push(c); },
  });
  doc.writes = writes;
  return doc;
}

describe('GitHub token storage', function() {
  it('returns null when nothing is saved', function() {
    assert.strictEqual(services.loadGithubToken(fakeStorage(), cookieDoc('')), null);
  });
  it('saves to and loads from localStorage, not a cookie', function() {
    var s = fakeStorage();
    var doc = cookieDoc('');
    services.saveGithubToken('gho_abc', s);
    assert.strictEqual(services.loadGithubToken(s, doc), 'gho_abc');
    assert.deepStrictEqual(doc.writes, []);
  });
  it('forgets the token on save(null)', function() {
    var s = fakeStorage({ __github_key: 'gho_abc' });
    services.saveGithubToken(null, s);
    assert.strictEqual(services.loadGithubToken(s, cookieDoc('')), null);
  });
  it('migrates a legacy cookie into localStorage and deletes the cookie', function() {
    var s = fakeStorage();
    var doc = cookieDoc('foo=1; __github_key=gho_old; bar=2');
    assert.strictEqual(services.loadGithubToken(s, doc), 'gho_old');
    assert.strictEqual(s._map.__github_key, 'gho_old');
    assert.deepStrictEqual(doc.writes, ['__github_key=;path=/;max-age=0']);
  });
  it('prefers an existing localStorage token over the legacy cookie', function() {
    var s = fakeStorage({ __github_key: 'gho_new' });
    var doc = cookieDoc('__github_key=gho_old');
    assert.strictEqual(services.loadGithubToken(s, doc), 'gho_new');
    assert.strictEqual(doc.writes.length, 1); // cookie still deleted
  });
});
