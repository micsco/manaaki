# Manaaki on mobile

Manaaki automatically keeps opened recipes and their images offline. Reading the
meal plan also downloads up to 21 linked recipes. There is no save-for-offline
button. Recipe responses remain fresh for 30 days; planning data uses the network
first and falls back to the last successful response when unavailable.

The data cache is limited to 150 recipe groups and 100 MiB. Recipe images and
details are evicted together. The 20 most recently accessed recipes receive
priority; other recipes are ranked by repeat usage and recency, with popularity
decaying over time. Individual responses larger than 12 MiB are not saved.
Storage failures do not prevent network responses from being displayed. Browser
storage eviction can clear the entire origin; the app requests persistent storage
automatically, but cannot force the browser to grant it.

The production build prerenders a neutral TanStack shell and precaches its JS,
CSS, and icons. User-rendered HTML and authentication callbacks are never cached.
Data caches are account-scoped. Sign-out and identity changes discard private
offline data and cooking progress. The cached identity is only for offline UI;
the server still authorizes every write.

Cooking checks, servings, and timers survive closing the app. Timer deadlines
include elapsed time while away. Browser suspension can delay alarms until the
app is active again. Screen wake lock is reacquired when cooking mode returns to
the foreground.

New app versions apply automatically at a safe moment, without a prompt:

- at launch, if the update is found before the first tap;
- on the next move to a different page, which becomes a full load of that page
  (search and filter changes on the same page don't count);
- after a minute in the background, or on return after five minutes away;
- after ten minutes without interaction on screen.

Updates wait while something would be lost or interrupted: a save or other write in
flight, an AI draft being written, text typed in the last 90 seconds, a running or
ringing timer, and (for in-place reloads only) an open dialog or cooking mode.
Components opt in with `useHoldAppUpdate`; writes through the API client are held
automatically. If an update has been held for 12 hours, a quiet **Update** prompt
appears instead.

Before the new version takes over, `src/pwa/readGate.ts` stops new reads and gives running
ones up to a second to finish. Chrome occasionally fails to hand over when the old service
worker is asked for something at the same moment, which left the page waiting for the
three-second fallback. Reads made with a plain `fetch` don't pass through the gate.

Unfinished text in forms and the AI recipe-version review are saved as drafts
(`usePersistentDraft`, 24-hour expiry, cleared on sign-out), so a reload brings them
back. A missing lazy-loaded file after a deploy triggers one reload to fetch the new
build, and a reload-loop guard stops repeats on the same build. Each update is
reported to PostHog from detection to reload, including reloads that stayed on the old
build and what held updates back; see `docs/observability.md`.
The worker retains two previous app-shell versions to support already-open tabs.

Shopping check-offs are queued automatically in account-scoped storage, with a
visible pending-sync count. Reopening, reconnecting, or returning to the app
retries synchronization; an open app also retries every 30 seconds while changes
are pending. The most recent local checked state wins. Sync reads the latest
server item before updating it, preserving its other fields. Deleted items are
removed from the queue. Permission failures retain the queue and show a sign-in
message. Adding or deleting items requires a connection.

Installation help lives in About Manaaki. Supported browsers expose a native
Install button; Safari receives home-screen instructions. Installed apps hide
that guidance. The manifest includes a stable identity, task shortcuts, and a
mobile screenshot. Fonts ship with the app and are included in the offline shell.
Mobile layouts respect safe areas, use larger touch targets, keep dialogs
scrollable in short viewports, and honor reduced-motion preferences.

## Refreshing data

Use **Refresh** in the header to reload the current data without restarting the
app or losing the selected date, filters, or cooking progress. The button stays
busy until active plan and list queries finish, and reports failures so you
can retry. Cached plan and list queries for other pages are marked stale and refresh in the
background when opened. Cached data stays visible during refresh. Recipe details
keep their existing long-lived offline cache and are not invalidated by Refresh.

Meal plans and shopping lists refresh every minute while their queries are in
use and the app is visible. After 30 seconds, returning to the app or opening a
page also refreshes them. Reconnecting always refreshes these queries. Background
polling is disabled; after an offline attempt polling pauses until another
refresh trigger. Existing offline fallback and queued shopping check-offs remain
in place. The recipe list refreshes every 30 minutes while visible and whenever the app
returns to the foreground. Successful imports invalidate the recipe list immediately,
even during that 30-minute window. Individual recipes
are not polled. Weather retains its five-minute interval.

Data refresh is separate from app version updates.
There is no custom pull-to-refresh gesture.

## Validation

Run `pnpm check:fix`, `pnpm type-check`, `pnpm test`, `pnpm build`, then
`pnpm test:pwa`. Install browser engines with
`pnpm exec playwright install chromium webkit` when needed.

CI runs the desktop, Android and iPhone browser tests as separate jobs on every push
to `main` and on pull requests. When one fails, its report is attached to the run.

The PWA suite runs the production build against a local fixture server, without
Mealie credentials. Chromium tests use browser offline mode. WebKit tests drop
the fixture server's connections because its Playwright offline-emulation mode
returns an internal navigation error with service workers. Both verify cached
reloads and persistent cooking checks. Physical installed iOS and Android testing
is still useful for OS-specific installation, keyboard, and suspension behaviour.

## Share a recipe into Manaaki

On Android, install Manaaki using Chrome, then share a recipe webpage, Instagram
post, or YouTube link and choose Manaaki. Existing installations may take time to
pick up the updated manifest. The share opens the import dialog with the URL
filled in; importing starts when you tap Import Recipe. Links embedded in shared
text or titles are supported. Sign-in preserves the incoming share.

The entry point is `/share?url=<encoded URL>`; `text` and `title` are also accepted.
It uses GET because receiving a share only opens a form. No recipe is created on
navigation or reload. The precached shell can open this page offline after an
online visit. The original shared link stays in the page URL across reloads;
importing requires connectivity. Edits to the input are saved as a draft and survive a reload.

Safari on iOS does not support PWA share targets. A Shortcuts share-sheet action
can use the same entry point without an API token:

1. Create a shortcut named “Import into Manaaki” and enable Show in Share Sheet.
2. Accept URLs and Text; use Get URLs from Shortcut Input and Get First Item.
3. URL Encode that URL.
4. Add a URL action containing `https://manaaki.micsco.nz/share?url=` followed by
   the encoded URL variable (use your own Manaaki origin if different).
5. Add Open URLs.

This opens Manaaki’s web import flow; iOS may open Safari rather than the installed
home-screen app. Sharing a page URL is supported; sharing screenshots or video
files is not part of this handler.

Manaaki sends the link to the existing Mealie URL importer. Video/social recipe
extraction depends on the installed Mealie version and its configured AI/audio
providers, and private or inaccessible posts can fail. Receiving a link does not
add transcription capabilities to the server.

References: [Chrome share target guide](https://developer.chrome.com/docs/capabilities/web-apis/web-share-target),
[MDN share_target](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/share_target),
[Mealie AI providers](https://docs.mealie.io/documentation/getting-started/installation/ai-providers/).
The PWA tests simulate incoming share URLs in Chromium and WebKit, including
review-before-import and reload. OS share-sheet registration still needs a
physical installed-device check.

## Import quality

After a URL import, Manaaki asks Mealie’s OpenAI ingredient parser to structure
unparsed ingredients and prepares suggestions automatically. Suggestions are not
saved until reviewed. Existing foods, units,
recipe references, ingredient headings, and instruction reference IDs are
preserved. A parsing failure keeps the imported recipe and shows a warning;
retry from the inline button above Ingredients, or Recipe actions → Review title
and ingredients. The same dialog can
correct a title supplied incorrectly by a source website’s recipe metadata.
Mealie must have its AI provider configured. Manaaki does not silently substitute
a different parser when the AI provider fails.

Parsing reads fresh data and refuses to overwrite ingredients that changed while
parsing was in progress. Successful recipe edits invalidate cached detail aliases
and recipe lists so that old offline data does not hide the change.


The review uses Mealie’s confidence threshold of 0.85 to highlight uncertain
suggestions. Confidence warnings do not block saving or require acknowledgements.
Unmatched foods/units and invalid amounts still need correction or an original-text
fallback.
Compare the original text, edit quantities and notes, choose existing foods or
units, or explicitly create missing records. New foods/units are added immediately
when their Create button is pressed, as in Mealie; canceling the review does not
remove those catalog records. Ingredient changes are applied only by Save ingredients. Keeping an original ingredient declines its suggestion. Suggestions
and review edits are saved as a per-user draft, so a reload reopens them without
parsing again; the draft is dropped if the recipe's ingredients change.

Reviewed against Mealie commit
[82387a2](https://github.com/mealie-recipes/mealie/blob/82387a281d6364b7e563bb9a93464eb662217193/frontend/app/composables/recipes/use-parse-ingredients-dialog.ts)
and its
[final ingredient review](https://github.com/mealie-recipes/mealie/blob/82387a281d6364b7e563bb9a93464eb662217193/frontend/app/components/Domain/Recipe/RecipePage/RecipePageParts/RecipeParseDialog/ParseDialogReview.vue).
