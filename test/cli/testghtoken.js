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
    services.saveGithubToken('gho_abc', 'public_repo', s);
    assert.strictEqual(services.loadGithubToken(s, doc), 'gho_abc');
    assert.deepStrictEqual(doc.writes, []);
  });
  it('forgets the token on save(null)', function() {
    var s = fakeStorage({ __github_key: 'gho_abc' });
    services.saveGithubToken(null, undefined, s);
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
  it('saves and forgets granted scopes with the token', function() {
    var s = fakeStorage();
    services.saveGithubToken('gho_abc', 'public_repo, gist', s);
    assert.strictEqual(services.loadGithubScopes(s), 'public_repo, gist');
    services.saveGithubToken(null, undefined, s);
    assert.strictEqual(services.loadGithubScopes(s), null);
  });
  it('assumes a legacy cookie token has repo scope', function() {
    var s = fakeStorage();
    services.loadGithubToken(s, cookieDoc('__github_key=gho_old'));
    assert.strictEqual(services.loadGithubScopes(s), 'repo');
  });
});

describe('GitHub scopes', function() {
  it('repo covers public_repo, not vice versa', function() {
    assert.ok(services.scopesCover('repo', 'repo'));
    assert.ok(services.scopesCover('repo', 'public_repo'));
    assert.ok(services.scopesCover('gist, repo', 'public_repo'));
    assert.ok(services.scopesCover('public_repo', 'public_repo'));
    assert.ok(!services.scopesCover('public_repo', 'repo'));
    assert.ok(!services.scopesCover('', 'public_repo'));
    assert.ok(!services.scopesCover(null, 'public_repo'));
  });
  it('recognizes Octokat 404 errors', function() {
    assert.ok(services.isNotFoundError(new Error('{"message":"Not Found"} GET https://api.github.com/repos/a/b Status: 404')));
    assert.ok(!services.isNotFoundError(new Error('x Status: 403')));
    assert.ok(!services.isNotFoundError(new Error('x Status: 4040')));
    assert.ok(!services.isNotFoundError(null));
  });
});

describe('GithubService private repo access', function() {
  function FakeOctokat() {}
  var notFound = () => Promise.reject(new Error('Not Found GET /repos/a/b Status: 404'));

  // a service whose login() records the requested scope instead of popping up
  function service(token, scopes) {
    var gh = new services.GithubService(FakeOctokat, token, scopes, null, null);
    gh.logins = [];
    gh.login = async function(scope) { this.logins.push(scope); this.githubToken = 't'; this.githubScopes = scope; };
    return gh;
  }

  it('hasScope needs a token and a covering scope', function() {
    assert.ok(!service(null, null).hasScope('public_repo'));
    assert.ok(service('t', 'public_repo').hasScope('public_repo'));
    assert.ok(!service('t', 'public_repo').hasScope('repo'));
    assert.ok(service('t', 'repo').hasScope('repo'));
  });
  it('upgrades to repo scope and retries once on 404 if the user agrees', async function() {
    var gh = service('t', 'public_repo');
    var calls = 0;
    var result = await gh.withPrivateRepoAccess(() => (++calls == 1 ? notFound() : Promise.resolve('ok')), () => true);
    assert.strictEqual(result, 'ok');
    assert.strictEqual(calls, 2);
    assert.deepStrictEqual(gh.logins, ['repo']);
  });
  it('does not upgrade if the user declines', async function() {
    var gh = service('t', 'public_repo');
    await assert.rejects(gh.withPrivateRepoAccess(notFound, () => false), /404/);
    assert.deepStrictEqual(gh.logins, []);
  });
  it('does not ask if the token already has repo scope', async function() {
    var gh = service('t', 'repo');
    var asked = false;
    await assert.rejects(gh.withPrivateRepoAccess(notFound, () => (asked = true)), /404/);
    assert.ok(!asked);
  });
  it('does not ask on errors other than 404', async function() {
    var gh = service('t', 'public_repo');
    var asked = false;
    var err = () => Promise.reject(new Error('Bad credentials Status: 401'));
    await assert.rejects(gh.withPrivateRepoAccess(err, () => (asked = true)), /401/);
    assert.ok(!asked);
  });
});
