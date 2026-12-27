# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased] - 2026-12-27

### Security

- **Scoped removed-review notice extraction (`src/shared/removedNotice.ts`, `src/content/content.ts`):**
  - Replaced the document-wide `[role="main"] div, [role="main"] span, div, span` fallback in `findRemovedNoticeText()` with `extractRemovedNoticeText()`.
  - Primary selector matches (`.zpEcLb`) and fallback matches now explicitly exclude user review containers (`[data-review-id]`, `.jftiEf`, `.wiI7pd`, `.MyEned`, `[role="feed"]`) and extension-injected elements (`[id^="echtstern-"]`, `.echtstern-popup-badge`).
  - Fallback detection is restricted to direct siblings of `.PPCwl` within the reviews summary header, bounded to `<= 350` characters, and requires both defamation reason and removal verb wording (`entfernt` / `removed`), preventing user review text from being concatenated with header numbers or used to spoof defamation removal notices.
- **Bounded removed-review range parsing and Monte Carlo simulation (`src/shared/parsing.ts`, `src/shared/estimate.ts`):**
  - Added `MAX_REMOVED_REVIEW_COUNT = 500` and `normalizeRemovedRange()` in `parseRemovedReviewRange()` so inverted ranges (`min > max`), negative values, open-ended thresholds `>= 500`, and oversized numeric ranges return `null`.
  - Hardened `calculateEstimate()` to clamp `rating` and `displayedRating` to `[0, 5]`, `reviewCount` to finite non-negative integers, `simulationCount` to `[1, 50_000]`, and `removedRange` / `adjustedRemovedRange` to `[0, 500]` with `min <= max`, plus a zero-denominator guard when `reviewCount + removedCount === 0`, preventing main-thread Denial of Service freezes and `NaN` results.
- **Runtime validation of `/api/place-matches` responses (`src/shared/tracking.ts`):**
  - Added `sanitizePopupMatch()` to validate confidence values, `[0, 5]` ratings, `[0, 10_000_000]` review counts, bounded `removedRange` intervals (`0 <= min <= max <= 500`), and `starBreakdown` entries before any remote match reaches `estimatePopupRating()` / `calculateEstimate()`. Invalid entries degrade safely to a neutral CTA (`confidence: 'none', place: null`) while preserving array index alignment.
  - Capped outgoing `/api/place-matches` candidate batches to 20 items and configured `fetch()` calls to both `/api/place-matches` and `/api/observations` with `credentials: 'omit'` and `referrerPolicy: 'no-referrer'`.
- **Background message sender and payload validation (`src/background/background.ts`):**
  - Extracted `handleRuntimeMessage()`, verifying non-null object payloads, matching `sender.id` against `browser.runtime.id`, and `Array.isArray(candidates)` on `FETCH_ECHTSTERN_MATCHES`.
- **Eliminated `innerHTML` usage (`src/content/content.ts`):**
  - Replaced `fallback.innerHTML = '&nbsp;'` in `cloneAyRuiSpacer()` with `textContent = '\u00a0'`.
  - Replaced `icon.innerHTML = svg` in `buildPopupIcon()` with `document.createElementNS('http://www.w3.org/2000/svg', ...)` using `<svg>` and `<path>` elements.
- **Least-privilege manifest permissions (`manifest.json`, `manifest.firefox.json`):**
  - Removed all Google Maps origins from `host_permissions`, retaining only `https://echtstern.de/*`.
  - Replaced wildcard subdomain `*.google.com` / `*.google.de` entries in `content_scripts[0].matches` with explicit host patterns (`google.com`, `www.google.com`, `maps.google.com`, `google.de`, `www.google.de`, `maps.google.de`).

### Privacy

- **Enforced `shareAnonymousStats` opt-out for place-match lookups (`src/content/content.ts`, `src/background/background.ts`, `src/shared/i18n.ts`):**
  - Gated `scanSidebarOverview()`, `scanResults()`, and `scanPopups()` on `settings.shareAnonymousStats` and Germany bounds before issuing `/api/place-matches` requests, and added `clearPopupAndSidebarBadges()` when `shareAnonymousStats` is disabled (including live updates via `storage.onChanged`).
  - Added defense-in-depth `loadSettings()` enforcement inside `background.ts` so both `FETCH_ECHTSTERN_MATCHES` and `SEND_ECHTSTERN_OBSERVATION` refuse network requests when `shareAnonymousStats` is `false`.
  - Updated German and English Settings help text (`anonymousStatsHelp`) to clarify that disabling the toggle stops both observation submissions and place-match lookups.
- **Canonicalized `sourceUrl` and removed viewport coordinate leakage (`src/shared/placeIdentity.ts`, `src/content/content.ts`):**
  - Added `sanitizeGoogleMapsSourceUrl()` to strip userinfo, URL fragments, viewport `/@lat,lng,zoom` path segments, and query parameters other than numeric `cid` before persisting `StoredLatestEstimate` / `StoredLatestContext` or sending `ObservationPayload.sourceUrl`.
  - Split `findPlaceCoordinatesFromUrl()` (`!3d...!4d...` place coordinates only) from `findCoordinatesFromUrl()` (which retains the viewport fallback strictly for the local Germany-bounds UI check) so user viewport coordinates are no longer sent in observations.

### Changed

- **Updated privacy and permission disclosures (`README.md`):**
  - Documented `/api/place-matches` lookups and the expanded scope of the `Anonymous observation data` / `Anonyme Beobachtungsdaten` toggle in both German and English sections.
  - Added `websiteUrl`, `websiteChecked`, and `businessCategory` to both language disclosures, clarified `sourceUrl` sanitization and explicit-place-only coordinate collection, and updated the `Permissions` / `Berechtigungen` sections to match the narrowed manifests.

### Tests

- Added `src/shared/removedNotice.test.ts` covering official `.zpEcLb` notices, scoped header sibling fallbacks, exclusion of spoofed review text, and prevention of cross-container text concatenation.
- Added `src/background/background.test.ts` verifying `shareAnonymousStats: false` enforcement for `FETCH_ECHTSTERN_MATCHES` and `SEND_ECHTSTERN_OBSERVATION`, plus rejection of malformed messages and foreign sender IDs.
- Extended `src/shared/parsing.test.ts`, `src/shared/estimate.test.ts`, `src/shared/tracking.test.ts`, and `src/shared/placeIdentity.test.ts` with regression tests for out-of-bounds/inverted ranges, zero-denominator estimates, `sanitizePopupMatch()` and `fetch()` privacy options, and `sanitizeGoogleMapsSourceUrl()`.

## [1.4.1]

- Existing baseline release prior to the 2026-12-27 security remediation.
