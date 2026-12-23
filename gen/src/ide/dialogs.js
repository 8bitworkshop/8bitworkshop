"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.setWaitDialog = setWaitDialog;
exports.setWaitProgress = setWaitProgress;
exports.alertError = alertError;
exports.alertInfo = alertInfo;
exports.fatalError = fatalError;
const util_1 = require("../common/util");
function setWaitDialog(b, message = "Please wait...") {
    if (b) {
        $("#pleaseWaitMessage").text(message);
        setWaitProgress(0);
        $("#pleaseWaitModal").modal('show');
    }
    else {
        setWaitProgress(1);
        $("#pleaseWaitModal").modal('hide');
    }
}
function setWaitProgress(prog) {
    $("#pleaseWaitProgressBar").css('width', (prog * 100) + '%').show();
}
// Alerts take plain text, not HTML: messages often include URLs, filenames
// or errors from imported repositories. Use "\n" for line breaks.
function alertError(s) {
    setWaitDialog(false);
    bootbox.alert({
        title: '<span class="glyphicon glyphicon-alert" aria-hidden="true"></span> Alert',
        message: (0, util_1.plainTextToHTML)(s)
    });
}
function alertInfo(s) {
    setWaitDialog(false);
    bootbox.alert((0, util_1.plainTextToHTML)(s));
}
function fatalError(s) {
    alertError(s);
    throw new Error(s);
}
//# sourceMappingURL=dialogs.js.map