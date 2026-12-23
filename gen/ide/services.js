"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FirebaseProjectFilesystem = exports.GithubService = void 0;
exports.getRepos = getRepos;
exports.forgetStoredGithubToken = forgetStoredGithubToken;
exports.hasSignedInBefore = hasSignedInBefore;
exports.setSignedInBefore = setSignedInBefore;
exports.scopesCover = scopesCover;
exports.isNotFoundError = isNotFoundError;
exports.isRateLimitError = isRateLimitError;
exports.isValidGithubName = isValidGithubName;
exports.isValidGithubBranch = isValidGithubBranch;
exports.isValidGithubTreePath = isValidGithubTreePath;
exports.parseGithubURL = parseGithubURL;
exports.githubImportNeedsConfirm = githubImportNeedsConfirm;
exports.gitBlobSHA = gitBlobSHA;
exports.diffFilesAgainstTree = diffFilesAgainstTree;
const links_1 = require("../common/links");
const util_1 = require("../common/util");
function getRepos() {
    var repos = {};
    for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i);
        if (key.startsWith('__repo__')) {
            var repodata = JSON.parse(localStorage.getItem(key));
            var path = key.substring('__repo__'.length);
            repos[path] = repodata;
        }
    }
    return repos;
}
// The GitHub OAuth token is kept only in memory (see GithubService), so other
// pages on our origin, such as old releases, can't read it from storage.
// These are the places where earlier versions saved it and its scopes.
const OLD_TOKEN_KEY = '__github_key'; // localStorage, and before that a cookie
const OLD_SCOPES_KEY = '__github_scopes';
// Set if the user has signed in from this browser. Not a secret; only used to
// word the "signing in" message.
const SIGNED_IN_BEFORE_KEY = '__github_signed_in';
/** Delete any GitHub token saved by an earlier version. Call at startup. */
function forgetStoredGithubToken(storage = localStorage, doc = document) {
    if (storage.getItem(OLD_TOKEN_KEY))
        setSignedInBefore(true, storage);
    storage.removeItem(OLD_TOKEN_KEY);
    storage.removeItem(OLD_SCOPES_KEY);
    doc.cookie = OLD_TOKEN_KEY + "=;path=/;max-age=0";
}
function hasSignedInBefore(storage = localStorage) {
    return storage.getItem(SIGNED_IN_BEFORE_KEY) != null;
}
function setSignedInBefore(b, storage = localStorage) {
    if (b)
        storage.setItem(SIGNED_IN_BEFORE_KEY, 'true');
    else
        storage.removeItem(SIGNED_IN_BEFORE_KEY);
}
/** True if a token with `granted` scopes can do what `needed` allows. */
function scopesCover(granted, needed) {
    if (granted == null)
        return false;
    var list = granted.split(',').map((s) => s.trim());
    // 'repo' is a superset of 'public_repo'
    return list.includes('repo') || list.includes(needed);
}
/**
 * True if an Octokat error is a 404. GitHub answers 404 (not 403) for a
 * private repo the token can't see, so this may mean "needs 'repo' scope".
 * Octokat errors carry no status field, only "... Status: 404" in the message.
 */
function isNotFoundError(e) {
    return /\bStatus: 404\b/.test(String(e && e.message));
}
/** True if an Octokat error means we've made too many API requests (few are allowed if signed out). */
function isRateLimitError(e) {
    var msg = String(e && e.message);
    return /\bStatus: (403|429)\b/.test(msg) && /rate limit/i.test(msg);
}
/**
 * True if `name` is a safe GitHub owner or repository name. Octokat pastes
 * these into API paths unescaped, so "..", "?" or "#" would redirect requests
 * (carrying the user's token) to other API endpoints.
 */
function isValidGithubName(name) {
    return /^[A-Za-z0-9_.-]+$/.test(name || '') && name != '.' && name != '..';
}
/**
 * True if `branch` is safe to pass to Octokat's unescaped ref path: no URL
 * separators/metacharacters or traversal segments (backslashes and %-escapes
 * can turn into '/' or '..' when the URL is normalized).
 */
function isValidGithubBranch(branch) {
    if (!branch || /[\\?#%\s\x00-\x1f\x7f]/.test(branch))
        return false;
    return branch.split('/').every((seg) => !!seg && seg != '.' && seg != '..');
}
/** True if `path` has no traversal segments or characters unsafe in tree lookups. */
function isValidGithubTreePath(path) {
    if (!path)
        return true;
    if (/[\\\x00-\x1f\x7f]/.test(path))
        return false;
    return path.split('/').every((seg) => !!seg && seg != '.' && seg != '..');
}
function parseGithubURL(ghurl) {
    var toks = (ghurl || '').split('/');
    if (toks.length < 5)
        return null;
    if (toks[0] != 'https:' || toks[1] != '')
        return null;
    if (toks[2] != 'github.com')
        return null;
    if (!isValidGithubName(toks[3]) || !isValidGithubName(toks[4]))
        return null;
    if (toks[5] && toks[5] != 'tree')
        return null;
    if (toks[5] == 'tree' && toks[6] && !isValidGithubBranch(toks[6]))
        return null;
    // ignore trailing slashes, e.g. tree/main/sub/
    var subtreepath = toks.length > 7 ? toks.slice(7).join('/').replace(/\/+$/, '') : undefined;
    if (subtreepath && !isValidGithubTreePath(subtreepath))
        return null;
    return { user: toks[3], repo: toks[4], repopath: toks[3] + '/' + toks[4], branch: toks[6], subtreepath: subtreepath };
}
/**
 * True if opening `ghurl` (from a ?githubURL= link) should ask the user before
 * importing: a link alone shouldn't load someone else's code into the IDE.
 * Not for invalid URLs (the import reports those) or repos already imported
 * (the import asks before replacing their local files).
 */
function githubImportNeedsConfirm(ghurl, repos) {
    var urlparse = parseGithubURL(ghurl);
    return !!urlparse && !repos[urlparse.repopath];
}
/** The git object ID of a blob with this content: SHA-1 of "blob <size>\0<content>". */
async function gitBlobSHA(data) {
    var bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    var header = new TextEncoder().encode('blob ' + bytes.length + '\0');
    var buf = new Uint8Array(header.length + bytes.length);
    buf.set(header);
    buf.set(bytes, header.length);
    var digest = new Uint8Array(await crypto.subtle.digest('SHA-1', buf));
    return Array.from(digest).map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** Files that are new or differ from the blobs in a (recursive) git tree listing. */
async function diffFilesAgainstTree(files, tree) {
    var shas = {};
    for (var entry of tree) {
        if (entry.type == 'blob')
            shas[entry.path] = entry.sha;
    }
    var changes = [];
    for (var file of files) {
        var old = shas[file.path];
        if (!old)
            changes.push({ file, status: 'added' });
        else if (old != await gitBlobSHA(file.data))
            changes.push({ file, status: 'modified' });
    }
    return changes;
}
class GithubService {
    constructor(githubCons, githubToken, githubScopes, store, project) {
        this.githubCons = githubCons;
        this.githubToken = githubToken;
        this.githubScopes = githubScopes;
        this.store = store;
        this.project = project;
        this.recreateGithub();
    }
    recreateGithub() {
        this.github = new this.githubCons({ token: this.githubToken });
    }
    /** True if we have a token that can do what `scope` allows. */
    hasScope(scope) {
        return !!(this.githubToken && this.githubToken.length) && scopesCover(this.githubScopes, scope);
    }
    /**
     * Sign in, asking only for `scope`. Public repos need just 'public_repo';
     * ask for 'repo' (all private repos, read/write) only when it's needed.
     * If the current token already covers `scope`, returns immediately.
     */
    async login(scope = 'public_repo') {
        if (this.hasScope(scope))
            return;
        // login via popup
        var provider = new firebase.auth.GithubAuthProvider();
        provider.addScope(scope);
        var result;
        try {
            result = await firebase.auth().signInWithPopup(provider);
        }
        catch (e) {
            if (e.code != 'auth/popup-blocked' || !this.onPopupBlocked || !await this.onPopupBlocked())
                throw e;
            result = await firebase.auth().signInWithPopup(provider);
        }
        this.githubToken = result.credential.accessToken;
        // GitHub may grant a different set than requested (a returning user keeps
        // earlier grants; a user can also decline some), so ask what we got
        this.githubScopes = await this.fetchGrantedScopes(scope);
        this.recreateGithub();
        setSignedInBefore(true);
        console.log("Signed in to GitHub, scopes: " + this.githubScopes);
    }
    /**
     * Run a GitHub operation; if it fails in a way that signing in might fix,
     * and `askUser()` agrees, sign in and retry once:
     * - 404 and our token can't see private repos: the repo may be private, so
     *   sign in with 'repo' scope. (We use only 'public_repo' by default.)
     * - rate limited while signed out: signing in raises the limit.
     */
    async withRepoAccess(op, askUser) {
        try {
            return await op();
        }
        catch (e) {
            var scope = isNotFoundError(e) ? 'repo' : isRateLimitError(e) ? 'public_repo' : null;
            if (!scope || this.hasScope(scope) || !await askUser(scope))
                throw e;
            await this.login(scope);
            return await op();
        }
    }
    /** Scopes of the current token, from the X-OAuth-Scopes response header. */
    async fetchGrantedScopes(requested) {
        try {
            var resp = await fetch('https://api.github.com/user', {
                headers: { Authorization: 'token ' + this.githubToken }
            });
            var scopes = resp.headers.get('X-OAuth-Scopes');
            if (scopes != null)
                return scopes;
        }
        catch (e) {
            console.log("could not fetch GitHub token scopes: " + e);
        }
        return requested; // best guess
    }
    logout() {
        // sign out even if we have no token, since Firebase remembers its own
        // session across page loads
        return firebase.auth().signOut().then(() => {
            setSignedInBefore(false);
            this.githubToken = null;
            this.githubScopes = null;
            this.recreateGithub();
        });
    }
    isFileIgnored(s) {
        s = s.toUpperCase();
        if (s.startsWith("LICENSE"))
            return true;
        if (s.startsWith("README"))
            return true;
        if (s.startsWith("."))
            return true;
        return false;
    }
    async getGithubSession(ghurl) {
        var urlparse = parseGithubURL(ghurl);
        if (!urlparse) {
            throw new Error("Please enter a valid GitHub URL.");
        }
        // use saved branch, or load default from rpo
        var saved = getRepos()[urlparse.repopath];
        var savedBranch = saved && saved.branch;
        if (savedBranch && !isValidGithubBranch(savedBranch))
            savedBranch = null;
        var branch = urlparse.branch || savedBranch;
        var repo = this.github.repos(urlparse.user, urlparse.repo);
        var isPrivate = saved && saved.private;
        if (1 || branch == null) {
            try {
                var info = await repo.fetch();
                branch = info.defaultBranch || "master";
                isPrivate = !!info.private;
                // remember, so next time we can ask for the right scope up front
                if (saved && !!saved.private != isPrivate) {
                    localStorage.setItem('__repo__' + urlparse.repopath, JSON.stringify(Object.assign(Object.assign({}, saved), { private: isPrivate })));
                }
            }
            catch (e) {
                console.log("could not fetch default branch: " + e);
                branch = "main";
            }
            console.log("branch =", branch);
        }
        var sess = {
            url: ghurl,
            user: urlparse.user,
            reponame: urlparse.repo,
            repopath: urlparse.repopath,
            branch: branch,
            private: isPrivate,
            subtreepath: urlparse.subtreepath,
            prefix: '', //this.getPrefix(urlparse.user, urlparse.repo),
            repo: repo,
            platform_id: this.project ? this.project.platform_id : (saved ? saved.platform_id : null)
        };
        //console.log(sess);
        return sess;
    }
    getGithubHEADTree(ghurl) {
        var sess;
        return this.getGithubSession(ghurl).then((session) => {
            sess = session;
            if (!isValidGithubBranch(sess.branch)) {
                throw new Error("Invalid branch name.");
            }
            return sess.repo.git.refs.heads(sess.branch).fetch();
        })
            .then((head) => {
            sess.head = head;
            sess.sha = head.object.sha;
            return sess.repo.git.trees(sess.sha).fetch();
        })
            .then((tree) => {
            if (sess.subtreepath) {
                for (let subtree of tree.tree) {
                    if (subtree.type == 'tree' && subtree.path == sess.subtreepath && subtree.sha) {
                        return sess.repo.git.trees(subtree.sha).fetch();
                    }
                }
                throw Error("Cannot find subtree '" + sess.subtreepath + "' in tree " + tree.sha);
            }
            return tree;
        })
            .then((tree) => {
            sess.tree = tree;
            return sess;
        });
    }
    bind(sess, dobind) {
        var key = '__repo__' + sess.repopath;
        if (dobind) {
            var repodata = {
                url: sess.url,
                branch: sess.branch,
                platform_id: sess.platform_id,
                mainPath: sess.mainPath,
                sha: sess.sha,
                private: sess.private
            };
            console.log('storing', repodata);
            localStorage.setItem(key, JSON.stringify(repodata));
        }
        else {
            localStorage.removeItem(key);
        }
    }
    import(ghurl) {
        var sess;
        return this.getGithubSession(ghurl).then((session) => {
            sess = session;
            // load README
            return sess.repo.contents('README.md').read();
        })
            .catch((e) => {
            console.log(e);
            console.log('no README.md found');
            // make user repo exists
            return sess.repo.fetch().then((_repo) => {
                return ''; // empty README
            });
        })
            .then((readme) => {
            var m;
            // check README for main file
            const re8main = /8bitworkshop.com[^)]+file=([^)&]+)/;
            m = re8main.exec(readme);
            if (m && m[1]) {
                console.log("main path: '" + m[1] + "'");
                sess.mainPath = m[1];
            }
            // check README for proper platform
            // unless we use githubURL=
            // TODO: cannot handle multiple URLs in README
            const re8plat = /8bitworkshop.com[^)]+platform=([A-Za-z0-9._\-]+)/;
            m = re8plat.exec(readme);
            if (m) {
                console.log("platform id: '" + m[1] + "'");
                if (sess.platform_id && !sess.platform_id.startsWith(m[1]))
                    throw Error("Platform mismatch: Repository is '" + m[1] + "', you have '" + sess.platform_id + "' selected.");
                sess.platform_id = m[1];
            }
            // bind to repository
            this.bind(sess, true);
            // get head commit
            return sess;
        });
    }
    pull(ghurl, deststore) {
        var sess;
        return this.getGithubHEADTree(ghurl).then((session) => {
            sess = session;
            let blobreads = [];
            sess.paths = [];
            sess.tree.tree.forEach((item) => {
                console.log(item.path, item.type, item.size);
                sess.paths.push(item.path);
                if (item.type == 'blob' && !this.isFileIgnored(item.path)) {
                    var read = sess.repo.git.blobs(item.sha).fetch().then((blob) => {
                        var path = sess.prefix + item.path;
                        var size = item.size;
                        var encoding = blob.encoding;
                        var data = blob.content;
                        if (blob.encoding == 'base64') {
                            var bindata = (0, util_1.stringToByteArray)(atob(data));
                            var isBinary = (0, util_1.isProbablyBinary)(item.path, bindata);
                            data = isBinary ? bindata : (0, util_1.byteArrayToUTF8)(bindata);
                        }
                        if (blob.size != data.length) {
                            data = data.slice(0, blob.size);
                        }
                        return (deststore || this.store).setItem(path, data);
                    });
                    blobreads.push(read);
                }
                else {
                    console.log("ignoring " + item.path);
                }
            });
            return Promise.all(blobreads);
        })
            .then((blobs) => {
            return sess;
        });
    }
    importAndPull(ghurl) {
        return this.import(ghurl).then((sess) => {
            return this.pull(ghurl);
        });
    }
    // caller must login(isprivate ? 'repo' : 'public_repo') first
    publish(reponame, desc, license, isprivate) {
        var repo;
        var platform_id = this.project.platform_id;
        var mainPath = this.project.stripLocalPath(this.project.mainPath);
        return this.github.user.repos.create({
            name: reponame,
            description: desc,
            private: isprivate,
            auto_init: false,
            license_template: license
        })
            .then((_repo) => {
            repo = _repo;
            // create README.md
            var s = (0, links_1.githubReadme)(reponame, platform_id, repo.htmlUrl, mainPath);
            var config = {
                message: '8bitworkshop: updated metadata in README.md',
                content: btoa(s)
            };
            return repo.contents('README.md').add(config);
        }).then(() => {
            return this.getGithubSession(repo.htmlUrl);
        });
    }
    /**
     * Find which `files` differ from the repository's HEAD, without uploading
     * anything, so the user can confirm before any data reaches GitHub. (Blobs
     * created and then abandoned stay fetchable by SHA in public repos.)
     * Returns the session to pass to commit(), and the changed files.
     */
    async previewCommit(ghurl, files) {
        var sess = await this.getGithubHEADTree(ghurl);
        if (sess.subtreepath) {
            throw Error("Sorry, right now you can only commit files to the root directory of a repository.");
        }
        // whole tree, so files in subdirectories (e.g. bin/) are compared too
        var fulltree = await sess.repo.git.trees(sess.sha).fetch({ recursive: 1 });
        // (if GitHub truncates a huge tree, unlisted files just show as "added")
        var changes = await diffFilesAgainstTree(files, fulltree.tree);
        return { sess, changes };
    }
    /** Commit `files` on top of the HEAD that previewCommit() saw; push() publishes it. */
    async commit(sess, message, files) {
        if (!message) {
            message = "updated from 8bitworkshop.com";
        }
        var blobs = await Promise.all(files.map((file) => {
            if (typeof file.data === 'string') {
                return sess.repo.git.blobs.create({
                    content: file.data,
                    encoding: 'utf-8'
                });
            }
            else {
                return sess.repo.git.blobs.create({
                    content: btoa((0, util_1.byteArrayToString)(file.data)),
                    encoding: 'base64'
                });
            }
        }));
        var newtree = await sess.repo.git.trees.create({
            tree: files.map((file, index) => {
                return {
                    path: file.path,
                    mode: '100644',
                    type: 'blob',
                    sha: blobs[index]['sha']
                };
            }),
            base_tree: sess.tree.sha
        });
        var commit1 = await sess.repo.git.commits.create({
            message: message,
            tree: newtree.sha,
            parents: [
                sess.head.object.sha
            ]
        });
        sess.commit = await sess.repo.commits(commit1.sha).fetch();
        return sess;
    }
    push(sess) {
        return sess.head.update({
            sha: sess.commit.sha
        }).then((update) => {
            return sess;
        });
    }
}
exports.GithubService = GithubService;
//
class FirebaseProjectFilesystem {
    constructor(user_id, store_id) {
        var database = firebase.database();
        this.ref = database.ref('users/' + user_id + "/" + store_id);
    }
    getChildForPath(path) {
        var encodedPath = encodeURIComponent(path).replace('-', '%2D').replace('.', '%2E');
        return this.ref.child(encodedPath);
    }
    async getFileData(path) {
        console.log(this.getChildForPath("test"));
        var snapshot = await this.getChildForPath(path).get();
        return snapshot.exists() ? snapshot.val().filedata : null;
    }
    async setFileData(path, data) {
        return this.getChildForPath(path).set({
            filedata: data
        });
    }
    onFileSystemUpdate(callback) {
        // not implemented
    }
}
exports.FirebaseProjectFilesystem = FirebaseProjectFilesystem;
//# sourceMappingURL=services.js.map