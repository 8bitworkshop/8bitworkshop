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
  it('deletes a token saved by an earlier version', function() {
    var s = fakeStorage({ __github_key: 'gho_abc', __github_scopes: 'repo', other: 'x' });
    var doc = cookieDoc('__github_key=gho_old');
    services.forgetStoredGithubToken(s, doc);
    assert.deepStrictEqual(s._map, { other: 'x', __github_signed_in: 'true' });
    assert.deepStrictEqual(doc.writes, ['__github_key=;path=/;max-age=0']);
  });
  it('does not claim a new user has signed in before', function() {
    var s = fakeStorage();
    services.forgetStoredGithubToken(s, cookieDoc(''));
    assert.ok(!services.hasSignedInBefore(s));
  });
});

describe('GithubService sign-in', function() {
  function FakeOctokat() {}
  var saved = {};
  var popups, signouts;

  // fake browser globals; each sign-in popup takes the next result, an Error to fail
  function setup(results) {
    popups = signouts = 0;
    function auth() {
      return {
        signInWithPopup: async () => {
          popups++;
          var r = results.shift();
          if (r instanceof Error) throw r;
          return { credential: { accessToken: r } };
        },
        signOut: async () => { signouts++; },
      };
    }
    auth.GithubAuthProvider = function() { this.addScope = () => { }; };
    global.firebase = { auth };
    global.localStorage = fakeStorage();
    global.fetch = async () => ({ headers: { get: () => 'public_repo' } });
    return new services.GithubService(FakeOctokat, null, null, null, null);
  }
  function blocked() { return Object.assign(new Error('blocked'), { code: 'auth/popup-blocked' }); }

  before(function() {
    for (var k of ['firebase', 'localStorage', 'fetch']) saved[k] = Object.getOwnPropertyDescriptor(global, k);
  });
  afterEach(function() {
    for (var k in saved) {
      delete global[k];
      if (saved[k]) Object.defineProperty(global, k, saved[k]);
    }
  });

  it('never writes the token to storage, and logout clears it', async function() {
    var gh = setup(['gho_secret']);
    await gh.login();
    assert.strictEqual(gh.githubToken, 'gho_secret');
    assert.deepStrictEqual(global.localStorage._map, { __github_signed_in: 'true' });
    await gh.login(); // already signed in
    assert.strictEqual(popups, 1);
    await gh.logout();
    assert.strictEqual(gh.githubToken, null);
    assert.deepStrictEqual(global.localStorage._map, {});
  });
  it('logs out of Firebase even without a token', async function() {
    await setup([]).logout();
    assert.strictEqual(signouts, 1);
  });
  it('retries a blocked popup after a new click', async function() {
    var gh = setup([blocked(), 'gho_secret']);
    gh.onPopupBlocked = async () => true;
    await gh.login();
    assert.strictEqual(gh.githubToken, 'gho_secret');
    assert.strictEqual(popups, 2);
  });
  it('fails if the user declines to retry a blocked popup', async function() {
    var gh = setup([blocked()]);
    gh.onPopupBlocked = async () => false;
    await assert.rejects(gh.login(), /blocked/);
    assert.strictEqual(popups, 1);
  });
  it('does not retry other sign-in errors', async function() {
    var gh = setup([Object.assign(new Error('closed'), { code: 'auth/popup-closed-by-user' })]);
    gh.onPopupBlocked = async () => { throw new Error('should not ask'); };
    await assert.rejects(gh.login(), /closed/);
  });
  it('remembers that a repository is private', async function() {
    var gh = setup([]);
    global.localStorage = fakeStorage({ '__repo__a/b': JSON.stringify({ url: 'https://github.com/a/b', mainPath: 'x.c' }) });
    global.localStorage.key = (i) => Object.keys(global.localStorage._map)[i];
    global.localStorage.length = 1;
    gh.github = { repos: () => ({ fetch: async () => ({ defaultBranch: 'main', private: true }) }) };
    var sess = await gh.getGithubSession('https://github.com/a/b');
    assert.strictEqual(sess.private, true);
    assert.deepStrictEqual(JSON.parse(global.localStorage._map['__repo__a/b']),
      { url: 'https://github.com/a/b', mainPath: 'x.c', private: true });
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

describe('GithubService repo access', function() {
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
    var result = await gh.withRepoAccess(() => (++calls == 1 ? notFound() : Promise.resolve('ok')), () => true);
    assert.strictEqual(result, 'ok');
    assert.strictEqual(calls, 2);
    assert.deepStrictEqual(gh.logins, ['repo']);
  });
  it('does not upgrade if the user declines', async function() {
    var gh = service('t', 'public_repo');
    await assert.rejects(gh.withRepoAccess(notFound, () => false), /404/);
    assert.deepStrictEqual(gh.logins, []);
  });
  it('does not ask if the token already has repo scope', async function() {
    var gh = service('t', 'repo');
    var asked = false;
    await assert.rejects(gh.withRepoAccess(notFound, () => (asked = true)), /404/);
    assert.ok(!asked);
  });
  it('offers a public_repo sign-in when rate limited while signed out', async function() {
    var limited = () => Promise.reject(new Error('{"message":"API rate limit exceeded for 1.2.3.4"} Status: 403'));
    var gh = service(null, null);
    var calls = 0, asked = [];
    var op = () => (++calls == 1 ? limited() : Promise.resolve('ok'));
    assert.strictEqual(await gh.withRepoAccess(op, async (scope) => { asked.push(scope); return true; }), 'ok');
    assert.deepStrictEqual(asked, ['public_repo']);
    assert.deepStrictEqual(gh.logins, ['public_repo']);
    // signing in again wouldn't help
    await assert.rejects(gh.withRepoAccess(limited, () => { throw new Error('should not ask'); }), /rate limit/);
  });
  it('does not ask on errors other than 404', async function() {
    var gh = service('t', 'public_repo');
    var asked = false;
    var err = () => Promise.reject(new Error('Bad credentials Status: 401'));
    await assert.rejects(gh.withRepoAccess(err, () => (asked = true)), /401/);
    assert.ok(!asked);
  });
});
