import { escapeHTML, getFilenameForPath, getFilenamePrefix, loadScript } from "../common/util";
import { alertError, alertInfo, setWaitDialog, setWaitProgress } from "./dialogs";
import { createNewPersistentStore } from "./project";
import { GHFile, GHFileChange, GHSession, GithubScope, GithubService, getRepos, githubImportNeedsConfirm, hasSignedInBefore, parseGithubURL } from "./services";
import { getCurrentMainFilename, getCurrentOutput, getCurrentProject, getPlatformStore, gotoNewLocation, projectWindows, repo_id } from "./ui";

declare var Octokat;
declare var firebase;

// Firebase scripts with their Subresource Integrity hashes, so a compromised
// CDN can't run other code in our page (which holds the GitHub token).
// To upgrade, change the version and recompute each hash:
//   curl -s URL | openssl dgst -sha384 -binary | openssl base64 -A
const FIREBASE_SCRIPTS: [string, string][] = [
    ['https://www.gstatic.com/firebasejs/8.8.1/firebase-app.js',
        'sha384-BvXT2V3YMqyl/jlViBLX/8O4XRdJWyQS0RXKDIAdACKkNOiqIWGknsIxhjzC92JY'],
    ['https://www.gstatic.com/firebasejs/8.8.1/firebase-auth.js',
        'sha384-p62xBRve8PdqGDGASZtZMuHgPsyPcT5VsFwgmz2p4zaFdEtt5ZzNqxK+CLzQS7xP'],
];

// Firebase web config (public identifiers, not secrets). This used to be
// loaded at runtime from https://8bitworkshop.com/config.js, which ran
// unpinned remote code, and ran production's script even on dev builds.
const FIREBASE_CONFIG = {
    apiKey: "AIzaSyAGUDD7a67Q06lfl4R5n3va5TPwYM8kaS8",
    authDomain: "bitworkshop-b7a2a.firebaseapp.com",
    databaseURL: "https://bitworkshop-b7a2a.firebaseio.com",
    projectId: "bitworkshop-b7a2a",
    storageBucket: "bitworkshop-b7a2a.appspot.com",
    messagingSenderId: "867564614307"
};

var githubService: Promise<GithubService>;

async function loadGithubService(): Promise<GithubService> {
    // load github API client
    await loadScript('lib/octokat.js');
    // load firebase (pinned by SRI hash, see FIREBASE_SCRIPTS)
    for (var [url, integrity] of FIREBASE_SCRIPTS) {
        await loadScript(url, integrity);
    }
    if (!firebase.apps.length) firebase.initializeApp(FIREBASE_CONFIG);
    // no token yet: the user signs in when an operation needs it
    var gh = new GithubService(Octokat, null, null, getPlatformStore(), getCurrentProject());
    gh.onPopupBlocked = () => promptSignIn("Your browser blocked the GitHub sign-in window.");
    console.log("loaded github service");
    return gh;
}

export function getGithubService(): Promise<GithubService> {
    if (!githubService) {
        // share the promise, so a call while it's loading doesn't load twice
        githubService = loadGithubService();
        githubService.catch(() => { githubService = null; }); // let the next call retry
    }
    return githubService;
}

/**
 * Start loading the GitHub service when a dialog that may need it opens.
 * Browsers block a popup that opens too long after a click, so the scripts
 * should be ready before the user clicks the dialog's button.
 */
function preloadGithubService() {
    getGithubService().catch((e) => console.log("could not preload github service", e));
}

/** Show `message` with a "Sign in" button; resolves true if clicked. The click also lets us open a popup. */
function promptSignIn(message: string): Promise<boolean> {
    return new Promise((resolve) => {
        setWaitDialog(false);
        bootbox.confirm({
            message: escapeHTML(message),
            buttons: { confirm: { label: "Sign in to GitHub" }, cancel: { label: "Cancel" } },
            callback: (ok) => {
                if (ok) setWaitDialog(true, "Signing in to GitHub...");
                resolve(!!ok);
            }
        });
    });
}

/** Sign in to GitHub if we don't already have a token for `scope`. */
async function signIn(gh: GithubService, scope: GithubScope) {
    if (gh.hasScope(scope)) return;
    setWaitDialog(true, hasSignedInBefore() ? "Reconnecting to GitHub..." : "Signing in to GitHub...");
    await gh.login(scope);
    setWaitDialog(true);
}

/** Is this an imported repository that we know is private? */
function isPrivateRepo(ghurl: string): boolean {
    var urlparse = parseGithubURL(ghurl);
    var saved = urlparse && getRepos()[urlparse.repopath];
    return !!(saved && saved.private);
}

export function getBoundGithubURL(): string {
    var toks = (repo_id || '').split('/');
    // repo_id comes from the query string, so validate it like any GitHub URL
    var ghurl = 'https://github.com/' + toks[0] + '/' + toks[1];
    if (toks.length != 2 || !parseGithubURL(ghurl)) {
        alertError("You are not in a GitHub repository. Choose one from the pulldown, or Import or Publish one.");
        return null;
    }
    return ghurl;
}

/** Ask before a ?githubURL= link imports a repository; true to go ahead. */
export function confirmGithubImport(githuburl: string): boolean {
    if (!githubImportNeedsConfirm(githuburl, getRepos())) return true;
    var repopath = parseGithubURL(githuburl).repopath;
    // native confirm() shows plain text, so the URL can't inject HTML
    return confirm(`Import the GitHub repository '${repopath}'? Its files will be saved in your browser, and its code will be built and run in the IDE. Only import repositories you trust.`);
}

// GITHUB stuff (TODO: move)

/**
 * Run a GitHub operation on a repository, offering to sign in if that might
 * fix an error (see GithubService.withRepoAccess).
 */
async function withRepoAccess<T>(gh: GithubService, ghurl: string, op: () => Promise<T>): Promise<T> {
    // signed out, a private repo would just 404, so sign in first
    if (isPrivateRepo(ghurl)) await signIn(gh, 'repo');
    return gh.withRepoAccess(op, (scope) => promptSignIn(scope == 'repo'
        ? "The repository was not found. If it is private, sign in to GitHub and allow access to private repositories."
        : "GitHub's limit for signed-out users has been reached. Sign in to continue."));
}


export async function importProjectFromGithub(githuburl: string, replaceURL: boolean) {
    var sess: GHSession;
    var urlparse = parseGithubURL(githuburl);
    if (!urlparse) {
        alertError('Could not parse GitHub URL.');
        return;
    }
    // redirect to repo if exists
    var existing = getRepos()[urlparse.repopath];
    if (existing && !confirm("You've already imported " + urlparse.repopath + " -- do you want to replace all local files?")) {
        return;
    }
    // create new store for imported repository
    setWaitDialog(true);
    var newstore = createNewPersistentStore(urlparse.repopath);
    // import into new store
    setWaitProgress(0.25);
    var gh = await getGithubService();
    return withRepoAccess(gh, githuburl, () => gh.import(githuburl)).then((sess1: GHSession) => {
        sess = sess1;
        setWaitProgress(0.75);
        return withRepoAccess(gh, githuburl, () => gh.pull(githuburl, newstore));
    }).then((sess2: GHSession) => {
        // TODO: only first session has mainPath?
        // reload repo
        setWaitDialog(false);
        gotoNewLocation(replaceURL, { repo: urlparse.repopath }); // file:sess.mainPath, platform:sess.platform_id};
    }).catch((e) => {
        setWaitDialog(false);
        console.log(e);
        alertError("Could not import " + githuburl + ". " + e);
    });
}

export async function _loginToGithub(e) {
    var gh = await getGithubService();
    signIn(gh, 'public_repo').then(() => {
        alertInfo("You are signed in to GitHub.");
    }).catch((e) => {
        alertError("Could not sign in. " + e);
    });
}

export async function _logoutOfGithub(e) {
    var gh = await getGithubService();
    gh.logout().then(() => {
        alertInfo("You are logged out of GitHub.");
    });
}

export function _importProjectFromGithub(e) {
    var modal = $("#importGithubModal");
    var btn = $("#importGithubButton");
    preloadGithubService();
    modal.modal('show');
    modal.off('shown.bs.modal').on('shown.bs.modal', () => $("#importGithubURL").trigger('focus'));
    $("#importGithubURL").off('keydown').on('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); btn.trigger('click'); }
    });
    btn.off('click').on('click', () => {
        var githuburl = $("#importGithubURL").val() + "";
        modal.modal('hide');
        importProjectFromGithub(githuburl, false);
    });
}

export function _publishProjectToGithub(e) {
    if (repo_id) {
        if (!confirm("This project (" + getCurrentProject().mainPath + ") is already bound to a GitHub repository. Do you want to re-publish to a new repository? (You can instead choose 'Push Changes' to update files in the existing repository.)"))
            return;
    }
    var modal = $("#publishGithubModal");
    var btn = $("#publishGithubButton");
    preloadGithubService();
    $("#githubRepoName").val(getFilenamePrefix(getFilenameForPath(getCurrentProject().mainPath)));
    modal.modal('show');
    btn.off('click').on('click', async () => {
        var name = $("#githubRepoName").val() + "";
        var desc = $("#githubRepoDesc").val() + "";
        var priv = $("#githubRepoPrivate").val() == 'private';
        var license = $("#githubRepoLicense").val() + "";
        var sess;
        if (!name) {
            alertError("You did not enter a project name.");
            return;
        }
        modal.modal('hide');
        setWaitDialog(true);
        var gh = await getGithubService();
        // private repos need 'repo' scope; public ones only 'public_repo'
        signIn(gh, priv ? 'repo' : 'public_repo').then(() => {
            setWaitProgress(0.25);
            return gh.publish(name, desc, license, priv);
        }).then((_sess) => {
            sess = _sess;
            setWaitProgress(0.5);
            // repo_id isn't bound yet, so pass the new repo's URL explicitly
            return pushChangesToGithub('initial import from 8bitworkshop.com', sess.url);
        }).then((pushed) => {
            if (!pushed) { setWaitDialog(false); return; } // push failed or was cancelled
            importProjectFromGithub(sess.url, false);
        }).catch((e) => {
            setWaitDialog(false);
            console.log(e);
            alertError("Could not publish GitHub repository: " + e);
        });
    });
}

export function _pushProjectToGithub(e) {
    var ghurl = getBoundGithubURL();
    if (!ghurl) return;
    var modal = $("#pushGithubModal");
    var btn = $("#pushGithubButton");
    preloadGithubService();
    modal.modal('show');
    btn.off('click').on('click', () => {
        var commitMsg = $("#githubCommitMsg").val() + "";
        modal.modal('hide');
        pushChangesToGithub(commitMsg);
    });
}

export function _pullProjectFromGithub(e) {
    var ghurl = getBoundGithubURL();
    if (!ghurl) return;
    preloadGithubService();
    bootbox.confirm("Pull from repository and replace all local files? Any changes you've made will be overwritten.",
        async (ok) => {
            if (ok) {
                setWaitDialog(true);
                var gh = await getGithubService();
                withRepoAccess(gh, ghurl, () => gh.pull(ghurl)).then((sess: GHSession) => {
                    setWaitDialog(false);
                    projectWindows.updateAllOpenWindows(getPlatformStore());
                }).catch((e) => {
                    console.log(e);
                    alertError("Could not pull from " + ghurl + ". " + e);
                });
            }
        });
}

/** Ask the user to confirm the files about to be pushed; resolves true to go ahead. */
function confirmCommit(changes: GHFileChange[]): Promise<boolean> {
    return new Promise((resolve) => {
        setWaitDialog(false);
        // anything changed?
        if (changes.length == 0) {
            alertInfo("No files changed.");
            resolve(false);
            return;
        }
        // build commit confirm message
        var msg = "Push these files to GitHub?<br/><br/>";
        for (var c of changes) {
            msg += escapeHTML(c.file.path) + ": " + c.status + "<br/>";
        }
        bootbox.confirm(msg, (ok) => resolve(!!ok));
    });
}

/** Commit and push the project's files; returns the session, or null if failed or cancelled. */
async function pushChangesToGithub(message: string, ghurl?: string): Promise<GHSession | null> {
    ghurl = ghurl || getBoundGithubURL();
    if (!ghurl) return null;
    // build file list for push
    var files: GHFile[] = [];
    for (var path in getCurrentProject().filedata) {
        var newpath = getCurrentProject().stripLocalPath(path);
        var data = getCurrentProject().filedata[path];
        if (newpath && data) {
            files.push({ path: newpath, data: data });
        }
    }
    // include built ROM file in bin/[mainfile].rom
    if (getCurrentOutput() instanceof Uint8Array) {
        let binpath = "bin/" + getCurrentMainFilename() + ".rom";
        files.push({ path: binpath, data: getCurrentOutput() as Uint8Array });
    }
    // push files
    setWaitDialog(true);
    var gh = await getGithubService();
    try {
        // ask for the right scope at once, so there's only one popup
        await signIn(gh, isPrivateRepo(ghurl) ? 'repo' : 'public_repo');
        setWaitProgress(0.25);
        // see what changed and confirm before uploading anything
        var { sess, changes } = await withRepoAccess(gh, ghurl, () => gh.previewCommit(ghurl, files));
        if (!await confirmCommit(changes)) return null;
        setWaitDialog(true);
        setWaitProgress(0.5);
        // upload only the changed files
        sess = await gh.commit(sess, message, changes.map((c) => c.file));
        await gh.push(sess);
        setWaitDialog(false);
        alertInfo("Pushed files to " + ghurl);
        return sess;
    } catch (e) {
        setWaitDialog(false);
        console.log(e);
        alertError("Could not push GitHub repository: " + e);
        return null;
    }
}

export function _removeRepository() {
    var ghurl = getBoundGithubURL();
    if (!ghurl) return;
    bootbox.prompt("<p>Are you sure you want to delete this repository (" + escapeHTML(ghurl) + ") from browser storage?</p><p>All changes since last commit will be lost.</p><p>Type DELETE to proceed.<p>", (yes) => {
        if (yes.trim().toUpperCase() == "DELETE") {
            removeRepository();
        }
    });
}

async function removeRepository() {
    var ghurl = getBoundGithubURL();
    setWaitDialog(true);
    let gh = await getGithubService();
    let sess = await gh.getGithubSession(ghurl);
    gh.bind(sess, false);
    // delete all keys in (repo) storage
    await getPlatformStore().keys().then((keys: string[]) => {
        return Promise.all(keys.map((key) => {
            return getPlatformStore().removeItem(key);
        }));
    });
    setWaitDialog(false);
    // leave repository
    gotoNewLocation(false, { repo: '/' });
}

