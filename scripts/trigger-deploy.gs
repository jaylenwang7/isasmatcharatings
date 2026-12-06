// Rebuilds the site whenever Isa submits the form or edits the response sheet, instead of waiting for the nightly run.
// This lives in the response Google Sheet's Apps Script project, not in GitHub; see the README for setup.

const REPO = 'jaylenwang7/isasmatcharatings';
const WORKFLOW = 'update-data.yml';

function triggerDeploy(e) {
  // Formatting doesn't change the site
  if (e && e.changeType === 'FORMAT') return;
  const token = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
  if (!token) throw new Error('No GITHUB_TOKEN script property; see "Deploy on form submission" in the README');
  // Throws on a non-2xx response (an expired token, or a disabled workflow), which makes Apps Script email a failure notice
  UrlFetchApp.fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`, {
    method: 'post',
    contentType: 'application/json',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
    },
    payload: JSON.stringify({ ref: 'main' }),
  });
}

// Run by hand once to set up, and again whenever Google emails "Authorization is required"
function installTrigger() {
  // Remove every earlier trigger, including ones from older versions of this script, so nothing deploys twice
  // or calls a function that no longer exists
  ScriptApp.getProjectTriggers().forEach((trigger) => ScriptApp.deleteTrigger(trigger));
  const spreadsheet = SpreadsheetApp.getActive();
  ScriptApp.newTrigger('triggerDeploy').forSpreadsheet(spreadsheet).onFormSubmit().create();
  // Rows typed or fixed straight in the sheet. A burst of edits deploys at most twice, since the workflow
  // keeps only the newest waiting run
  ScriptApp.newTrigger('triggerDeploy').forSpreadsheet(spreadsheet).onChange().create();
}
