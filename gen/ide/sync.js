"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getGithubService = getGithubService;
exports.getBoundGithubURL = getBoundGithubURL;
exports.confirmGithubImport = confirmGithubImport;
exports.importProjectFromGithub = importProjectFromGithub;
exports._loginToGithub = _loginToGithub;
exports._logoutOfGithub = _logoutOfGithub;
exports._importProjectFromGithub = _importProjectFromGithub;
exports._publishProjectToGithub = _publishProjectToGithub;
exports._pushProjectToGithub = _pushProjectToGithub;
exports._pullProjectFromGithub = _pullProjectFromGithub;
exports._removeRepository = _removeRepository;
const util_1 = require("../common/util");
const dialogs_1 = require("./dialogs");
const project_1 = require("./project");
const services_1 = require("./services");
const ui_1 = require("./ui");
// Firebase 8.8.1, unmodified copies of
// https://www.gstatic.com/firebasejs/8.8.1/firebase-{app,auth}.js
// Served by us so a CDN can't run other code in our page (which holds the
// GitHub token), and a Content Security Policy needn't allow gstatic.com.
const FIREBASE_SCRIPTS = ['lib/firebase-app.js', 'lib/firebase-auth.js'];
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
var githubService;
async function loadGithubService() {
    // load github API client
    await (0, util_1.loadScript)('lib/octokat.js');
    for (var url of FIREBASE_SCRIPTS) {
        await (0, util_1.loadScript)(url);
    }
    if (!firebase.apps.length)
        firebase.initializeApp(FIREBASE_CONFIG);
    // no token yet: the user signs in when an operation needs it
    var gh = new services_1.GithubService(Octokat, null, null, (0, ui_1.getPlatformStore)(), (0, ui_1.getCurrentProject)());
    gh.onPopupBlocked = () => promptSignIn("Your browser blocked the GitHub sign-in window.");
    console.log("loaded github service");
    return gh;
}
function getGithubService() {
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
function promptSignIn(message) {
    return new Promise((resolve) => {
        (0, dialogs_1.setWaitDialog)(false);
        bootbox.confirm({
            message: (0, util_1.escapeHTML)(message),
            buttons: { confirm: { label: "Sign in to GitHub" }, cancel: { label: "Cancel" } },
            callback: (ok) => {
                if (ok)
                    (0, dialogs_1.setWaitDialog)(true, "Signing in to GitHub...");
                resolve(!!ok);
            }
        });
    });
}
/** Sign in to GitHub if we don't already have a token for `scope`. */
async function signIn(gh, scope) {
    if (gh.hasScope(scope))
        return;
    (0, dialogs_1.setWaitDialog)(true, (0, services_1.hasSignedInBefore)() ? "Reconnecting to GitHub..." : "Signing in to GitHub...");
    await gh.login(scope);
    (0, dialogs_1.setWaitDialog)(true);
}
/** Is this an imported repository that we know is private? */
function isPrivateRepo(ghurl) {
    var urlparse = (0, services_1.parseGithubURL)(ghurl);
    var saved = urlparse && (0, services_1.getRepos)()[urlparse.repopath];
    return !!(saved && saved.private);
}
function getBoundGithubURL() {
    var toks = (ui_1.repo_id || '').split('/');
    // repo_id comes from the query string, so validate it like any GitHub URL
    var ghurl = 'https://github.com/' + toks[0] + '/' + toks[1];
    if (toks.length != 2 || !(0, services_1.parseGithubURL)(ghurl)) {
        (0, dialogs_1.alertError)("You are not in a GitHub repository. Choose one from the pulldown, or Import or Publish one.");
        return null;
    }
    return ghurl;
}
/** Ask before a ?githubURL= link imports a repository; true to go ahead. */
function confirmGithubImport(githuburl) {
    if (!(0, services_1.githubImportNeedsConfirm)(githuburl, (0, services_1.getRepos)()))
        return true;
    var repopath = (0, services_1.parseGithubURL)(githuburl).repopath;
    // native confirm() shows plain text, so the URL can't inject HTML
    return confirm(`Import the GitHub repository '${repopath}'? Its files will be saved in your browser, and its code will be built and run in the IDE. Only import repositories you trust.`);
}
// GITHUB stuff (TODO: move)
/**
 * Run a GitHub operation on a repository, offering to sign in if that might
 * fix an error (see GithubService.withRepoAccess).
 */
async function withRepoAccess(gh, ghurl, op) {
    // signed out, a private repo would just 404, so sign in first
    if (isPrivateRepo(ghurl))
        await signIn(gh, 'repo');
    return gh.withRepoAccess(op, (scope) => promptSignIn(scope == 'repo'
        ? "The repository was not found. If it is private, sign in to GitHub and allow access to private repositories."
        : "GitHub's limit for signed-out users has been reached. Sign in to continue."));
}
async function importProjectFromGithub(githuburl, replaceURL) {
    var sess;
    var urlparse = (0, services_1.parseGithubURL)(githuburl);
    if (!urlparse) {
        (0, dialogs_1.alertError)('Could not parse GitHub URL.');
        return;
    }
    // redirect to repo if exists
    var existing = (0, services_1.getRepos)()[urlparse.repopath];
    if (existing && !confirm("You've already imported " + urlparse.repopath + " -- do you want to replace all local files?")) {
        return;
    }
    // create new store for imported repository
    (0, dialogs_1.setWaitDialog)(true);
    var newstore = (0, project_1.createNewPersistentStore)(urlparse.repopath);
    // import into new store
    (0, dialogs_1.setWaitProgress)(0.25);
    var gh = await getGithubService();
    return withRepoAccess(gh, githuburl, () => gh.import(githuburl)).then((sess1) => {
        sess = sess1;
        (0, dialogs_1.setWaitProgress)(0.75);
        return withRepoAccess(gh, githuburl, () => gh.pull(githuburl, newstore));
    }).then((sess2) => {
        // TODO: only first session has mainPath?
        // reload repo
        (0, dialogs_1.setWaitDialog)(false);
        (0, ui_1.gotoNewLocation)(replaceURL, { repo: urlparse.repopath }); // file:sess.mainPath, platform:sess.platform_id};
    }).catch((e) => {
        (0, dialogs_1.setWaitDialog)(false);
        console.log(e);
        (0, dialogs_1.alertError)("Could not import " + githuburl + ". " + e);
    });
}
async function _loginToGithub(e) {
    var gh = await getGithubService();
    signIn(gh, 'public_repo').then(() => {
        (0, dialogs_1.alertInfo)("You are signed in to GitHub.");
    }).catch((e) => {
        (0, dialogs_1.alertError)("Could not sign in. " + e);
    });
}
async function _logoutOfGithub(e) {
    var gh = await getGithubService();
    gh.logout().then(() => {
        (0, dialogs_1.alertInfo)("You are logged out of GitHub.");
    });
}
function _importProjectFromGithub(e) {
    var modal = $("#importGithubModal");
    var btn = $("#importGithubButton");
    preloadGithubService();
    modal.modal('show');
    modal.off('shown.bs.modal').on('shown.bs.modal', () => $("#importGithubURL").trigger('focus'));
    $("#importGithubURL").off('keydown').on('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            btn.trigger('click');
        }
    });
    btn.off('click').on('click', () => {
        var githuburl = $("#importGithubURL").val() + "";
        modal.modal('hide');
        importProjectFromGithub(githuburl, false);
    });
}
function _publishProjectToGithub(e) {
    if (ui_1.repo_id) {
        if (!confirm("This project (" + (0, ui_1.getCurrentProject)().mainPath + ") is already bound to a GitHub repository. Do you want to re-publish to a new repository? (You can instead choose 'Push Changes' to update files in the existing repository.)"))
            return;
    }
    var modal = $("#publishGithubModal");
    var btn = $("#publishGithubButton");
    preloadGithubService();
    $("#githubRepoName").val((0, util_1.getFilenamePrefix)((0, util_1.getFilenameForPath)((0, ui_1.getCurrentProject)().mainPath)));
    modal.modal('show');
    btn.off('click').on('click', async () => {
        var name = $("#githubRepoName").val() + "";
        var desc = $("#githubRepoDesc").val() + "";
        var priv = $("#githubRepoPrivate").val() == 'private';
        var license = $("#githubRepoLicense").val() + "";
        var sess;
        if (!name) {
            (0, dialogs_1.alertError)("You did not enter a project name.");
            return;
        }
        modal.modal('hide');
        (0, dialogs_1.setWaitDialog)(true);
        var gh = await getGithubService();
        // private repos need 'repo' scope; public ones only 'public_repo'
        signIn(gh, priv ? 'repo' : 'public_repo').then(() => {
            (0, dialogs_1.setWaitProgress)(0.25);
            return gh.publish(name, desc, license, priv);
        }).then((_sess) => {
            sess = _sess;
            (0, dialogs_1.setWaitProgress)(0.5);
            // repo_id isn't bound yet, so pass the new repo's URL explicitly
            return pushChangesToGithub('initial import from 8bitworkshop.com', sess.url);
        }).then((pushed) => {
            if (!pushed) {
                (0, dialogs_1.setWaitDialog)(false);
                return;
            } // push failed or was cancelled
            importProjectFromGithub(sess.url, false);
        }).catch((e) => {
            (0, dialogs_1.setWaitDialog)(false);
            console.log(e);
            (0, dialogs_1.alertError)("Could not publish GitHub repository: " + e);
        });
    });
}
function _pushProjectToGithub(e) {
    var ghurl = getBoundGithubURL();
    if (!ghurl)
        return;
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
function _pullProjectFromGithub(e) {
    var ghurl = getBoundGithubURL();
    if (!ghurl)
        return;
    preloadGithubService();
    bootbox.confirm("Pull from repository and replace all local files? Any changes you've made will be overwritten.", async (ok) => {
        if (ok) {
            (0, dialogs_1.setWaitDialog)(true);
            var gh = await getGithubService();
            withRepoAccess(gh, ghurl, () => gh.pull(ghurl)).then((sess) => {
                (0, dialogs_1.setWaitDialog)(false);
                ui_1.projectWindows.updateAllOpenWindows((0, ui_1.getPlatformStore)());
            }).catch((e) => {
                console.log(e);
                (0, dialogs_1.alertError)("Could not pull from " + ghurl + ". " + e);
            });
        }
    });
}
/** Ask the user to confirm the files about to be pushed; resolves true to go ahead. */
function confirmCommit(changes) {
    return new Promise((resolve) => {
        (0, dialogs_1.setWaitDialog)(false);
        // anything changed?
        if (changes.length == 0) {
            (0, dialogs_1.alertInfo)("No files changed.");
            resolve(false);
            return;
        }
        // build commit confirm message
        var msg = "Push these files to GitHub?<br/><br/>";
        for (var c of changes) {
            msg += (0, util_1.escapeHTML)(c.file.path) + ": " + c.status + "<br/>";
        }
        bootbox.confirm(msg, (ok) => resolve(!!ok));
    });
}
/** Commit and push the project's files; returns the session, or null if failed or cancelled. */
async function pushChangesToGithub(message, ghurl) {
    ghurl = ghurl || getBoundGithubURL();
    if (!ghurl)
        return null;
    // build file list for push
    var files = [];
    for (var path in (0, ui_1.getCurrentProject)().filedata) {
        var newpath = (0, ui_1.getCurrentProject)().stripLocalPath(path);
        var data = (0, ui_1.getCurrentProject)().filedata[path];
        if (newpath && data) {
            files.push({ path: newpath, data: data });
        }
    }
    // include built ROM file in bin/[mainfile].rom
    if ((0, ui_1.getCurrentOutput)() instanceof Uint8Array) {
        let binpath = "bin/" + (0, ui_1.getCurrentMainFilename)() + ".rom";
        files.push({ path: binpath, data: (0, ui_1.getCurrentOutput)() });
    }
    // push files
    (0, dialogs_1.setWaitDialog)(true);
    var gh = await getGithubService();
    try {
        // ask for the right scope at once, so there's only one popup
        await signIn(gh, isPrivateRepo(ghurl) ? 'repo' : 'public_repo');
        (0, dialogs_1.setWaitProgress)(0.25);
        // see what changed and confirm before uploading anything
        var { sess, changes } = await withRepoAccess(gh, ghurl, () => gh.previewCommit(ghurl, files));
        if (!await confirmCommit(changes))
            return null;
        (0, dialogs_1.setWaitDialog)(true);
        (0, dialogs_1.setWaitProgress)(0.5);
        // upload only the changed files
        sess = await gh.commit(sess, message, changes.map((c) => c.file));
        await gh.push(sess);
        (0, dialogs_1.setWaitDialog)(false);
        (0, dialogs_1.alertInfo)("Pushed files to " + ghurl);
        return sess;
    }
    catch (e) {
        (0, dialogs_1.setWaitDialog)(false);
        console.log(e);
        (0, dialogs_1.alertError)("Could not push GitHub repository: " + e);
        return null;
    }
}
function _removeRepository() {
    var ghurl = getBoundGithubURL();
    if (!ghurl)
        return;
    bootbox.prompt("<p>Are you sure you want to delete this repository (" + (0, util_1.escapeHTML)(ghurl) + ") from browser storage?</p><p>All changes since last commit will be lost.</p><p>Type DELETE to proceed.<p>", (yes) => {
        if (yes.trim().toUpperCase() == "DELETE") {
            removeRepository();
        }
    });
}
async function removeRepository() {
    var ghurl = getBoundGithubURL();
    (0, dialogs_1.setWaitDialog)(true);
    let gh = await getGithubService();
    let sess = await gh.getGithubSession(ghurl);
    gh.bind(sess, false);
    // delete all keys in (repo) storage
    await (0, ui_1.getPlatformStore)().keys().then((keys) => {
        return Promise.all(keys.map((key) => {
            return (0, ui_1.getPlatformStore)().removeItem(key);
        }));
    });
    (0, dialogs_1.setWaitDialog)(false);
    // leave repository
    (0, ui_1.gotoNewLocation)(false, { repo: '/' });
}
//# sourceMappingURL=sync.js.map