import { plainTextToHTML } from "../common/util";

export function setWaitDialog(b: boolean, message: string = "Please wait...") {
    if (b) {
        $("#pleaseWaitMessage").text(message);
        setWaitProgress(0);
        $("#pleaseWaitModal").modal('show');
    } else {
        setWaitProgress(1);
        $("#pleaseWaitModal").modal('hide');
    }
}

export function setWaitProgress(prog: number) {
    $("#pleaseWaitProgressBar").css('width', (prog * 100) + '%').show();
}

// Alerts take plain text, not HTML: messages often include URLs, filenames
// or errors from imported repositories. Use "\n" for line breaks.
export function alertError(s: string) {
    setWaitDialog(false);
    bootbox.alert({
        title: '<span class="glyphicon glyphicon-alert" aria-hidden="true"></span> Alert',
        message: plainTextToHTML(s)
    });
}

export function alertInfo(s: string) {
    setWaitDialog(false);
    bootbox.alert(plainTextToHTML(s));
}

export function fatalError(s: string) {
    alertError(s);
    throw new Error(s);
}

