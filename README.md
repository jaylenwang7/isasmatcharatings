# isasmatcharatings

Isa's matcha tier list, live at https://jaylenwang.com/isasmatcharatings/.

## How it updates

1. Isa submits a review through the Google Form, which adds a row to the response Google Sheet.
2. The `Update Data and Deploy` workflow runs `scripts/fetch_data.py`, which reads the sheet, geocodes each address, and downloads and resizes each photo from Drive.
3. The workflow builds the React app and deploys it to GitHub Pages.

The workflow runs on every push to `main`, whenever Isa submits the form or edits the sheet (once the Apps Script trigger below is set up), and nightly as a backstop.
The nightly run is scheduled for midnight UTC, but GitHub starts scheduled runs hours late.
It can also be run by hand from the Actions tab.

Reviews that can't be published (for example, a tier that isn't S to F) are listed in the workflow run's summary.
So are reviews that are in the list but not on the map, because their address couldn't be found; filling in the sheet's lat/long column gives them a pin.
So are dates in `When did you go?` that look mistyped, under `Check a date`.

Another review of a place that's already on the list becomes another visit to it: the newest grade shows, and the earlier visits stay in its note.
The place is matched by its name and location, and leaving the tier blank keeps the grade it had.
Either location column can hold an address or a Google Maps link; an address is the most reliable.

## Deploy and check

`scripts/check-deploy.sh` watches the deploy and then confirms the live site is serving reviews, listing any reviews the run skipped or couldn't put on the map:

```sh
scripts/check-deploy.sh            # watch the run for the current commit
scripts/check-deploy.sh --push     # push the current branch first, then watch
scripts/check-deploy.sh --refresh  # rebuild from the sheet now, without a commit
```

It also stops early if GitHub has disabled the workflow, and prints the command to re-enable it.

The repository must stay public: GitHub Pages only serves private repositories on paid plans.
GitHub turns off a public repo's workflows after 60 days without a commit, and then nothing deploys, not even pushes or form submissions.
`.github/workflows/keepalive.yml` prevents that by pushing an empty commit after 45 quiet days, so pull before you push if the repo has been idle.

## Deploy on form submission

`scripts/trigger-deploy.gs` starts the workflow whenever a form response arrives or the sheet is edited, so the site updates within a few minutes.
To set it up:

1. Create a fine-grained GitHub token at https://github.com/settings/personal-access-tokens with access to only this repository and the **Actions: Read and write** permission.
2. In the response Google Sheet, open **Extensions > Apps Script** and replace the code with `scripts/trigger-deploy.gs`.
3. In the Apps Script editor, open **Project Settings > Script Properties** and add a property named `GITHUB_TOKEN` with the token as its value.
4. Select `installTrigger` in the toolbar, click **Run**, and approve the permissions prompt with every box ticked. It replaces any earlier triggers.
5. Select `triggerDeploy`, click **Run**, and check that a new run appears in the Actions tab.

Apps Script emails you a summary of any failures:

- **Authorization is required to perform that action:** Google dropped the script's permissions; run `installTrigger` again and approve.
- **Returned code 401:** the token expired or was revoked; create a new one and replace the `GITHUB_TOKEN` property.
- **Any other returned code:** the message says what GitHub refused; usually the token lacks **Actions: Read and write** on this repository, or the workflow was disabled (`gh workflow enable update-data.yml`).

## Secrets

The workflow needs two repository secrets:

- `GOOGLE_SHEETS_CREDENTIALS`: the JSON key of a Google service account that the sheet and the photo upload folder are shared with.
- `SHEET_ID`: the ID of the response sheet.

## Tests and checks

Every deploy runs these first, and a failure stops the deploy, leaving the live site as it was:

- `pytest scripts` tests the data pipeline's parsing (cities, tiers, timestamps, coordinates, photo resizing). Install with `pip install -r scripts/requirements-dev.txt`.
- `npm test` tests the site's data handling, links, and notes formatting.
- `npm run build` fails if the JavaScript grows past its size budget (`scripts/check-bundle-size.js`), then puts a short version of the list into the page so it shows right away (`scripts/prepare-page.js`).

`fetch_data.py` also stops if the sheet loses its `Place Name` or `Tier Rating` column, and warns in the run summary if another column is missing or a field is suddenly empty on most reviews, which usually means a form question was renamed.

`.github/workflows/check-live-site.yml` runs `scripts/check_live_site.py` daily, checking that the live site serves its reviews, fonts, and every photo; a failed run emails you.
Run it yourself any time with `python3 scripts/check_live_site.py`.

## Local development

```sh
npm ci
npm start
```

`public/data/places.json` is empty in the repository, so the page shows no reviews.
To develop against the live reviews and photos, point the app at the live data:

```sh
REACT_APP_DATA_URL=https://jaylenwang.com/isasmatcharatings/data/places.json npm start
```
