# DZ Transport

A static, multilingual transport inquiry site for Slovenia and Europe. DZ Transport collects requests, prepares individual offers and coordinates arrangements with suitable transport providers.

| Area | Implementation |
| --- | --- |
| Site | Astro 7, TypeScript and CSS with static HTML |
| Languages | Slovenian at the site root, English under `/en/`, German under `/de/` |
| Forms | Six-step inquiry and separate partner application, each with a configurable HTTPS endpoint |
| Hosting | GitHub Pages review preview and Cloudflare Pages production |
| Data | Supabase backs the optional authenticated portal and private transport workflows. |

See the [V1–V5 audit and V6 delivery matrix](V5-AUDIT.md), [GitHub Pages owner setup](GITHUB-PAGES-SETUP.md) and [Quick Deal setup](QUICK-DEAL.md).

## Run locally

Use Node.js 24 and npm.

```sh
npm ci
npm run dev
```

```sh
npm run lint
npm test
npm run build
npm run verify
npx playwright install chromium
npm run test:browser
```

`npm run verify` checks the current build. When setting `SITE_URL` and `BASE_PATH`, pass the same values to the build, verification and browser tests. Set `ASTRO_TELEMETRY_DISABLED=1` to disable Astro development telemetry.

## Source map

- `config/site.json` contains operator details, endpoints, active languages and feature flags. Set the origin and base path using `SITE_URL` and `BASE_PATH`.
- `src/lib/routes.ts` defines the routes and language-specific slugs.
- `src/lib/content.ts`, `editorial.ts`, `form-copy.ts` and `form-schema.mjs` define localized content and form fields.
- `src/components/` contains the shared layout, page templates, form controls and transport cards.
- `src/lib/forms.ts` drives the wizard, partner form, validation, review and submission.
- `src/lib/form-core.mjs` contains testable helpers for dates, phone numbers, references, payloads and request handling.
- `src/styles/site.css` defines the design system and responsive layout.
- `scripts/`, `tests/`, and `.github/workflows/pages.yml` contain checks and deployment automation.

The site includes the homepage, service overview, six service details and four European corridors, transport inquiry, business and partner pages, process, FAQ, about, contact, privacy, terms, cookies, confirmation and custom 404. Each page type has three language variants.

[Set up forms and configuration](SETUP.md) · [Preview and production deployment](DEPLOYMENT.md) · [Review launch checklist](LAUNCH-CHECKLIST.md) · [Security](SECURITY.md) · [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md)

## Assets

The favicon and wordmark are original temporary artwork. Photography is illustrative and does not depict the operator’s assets. The photographs are sourced from Unsplash under its [license](https://unsplash.com/license). The CDN links identify the original photographs.

- Hero truck and mobile crop [Unsplash](https://images.unsplash.com/photo-1601584115197-04ecc0da31d7)
- Vehicle [Unsplash](https://images.unsplash.com/photo-1492144534655-ae79c964c9d7)
- Warehouse [Unsplash](https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d)
- Container yard [Unsplash](https://images.unsplash.com/photo-1494412519320-aa613dfb7738)
- Moving crew [Unsplash](https://images.unsplash.com/photo-1600518464441-9154a4dea21b)
- Logistics yard [Unsplash](https://images.unsplash.com/photo-1565793298595-6a879b1d9492)
- Metalworking [Unsplash](https://images.unsplash.com/photo-1504917595217-d4dc5ebe6122)
- Coverage illustration uses public-domain country outlines from [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/). The locally served desktop and mobile images use the existing Natural Earth outlines and city positions for Ljubljana, Munich, Vienna, Milan and Zagreb. Dashed lines illustrate connections between these cities.

## V2 launch configuration

The default build is a noindex preview with both submissions disabled. Start with [OWNER-CONFIGURATION.md](OWNER-CONFIGURATION.md), then follow [DEPLOYMENT.md](DEPLOYMENT.md). The [private management specification](docs/DZ-TRANSPORT-MANAGER.md) covers future intake, dispatch, reporting and CRM integration.

The service cards and service headers use 420 px and 800 px WebP variants of the same licensed source images. The corresponding original JPEGs are used for social sharing. The existing DZ Transport wordmark remains provisional.

## V3 portal and intake

The static Astro preview retains the public site and disables live submissions and portal access. The staged V3 portal uses Supabase Auth and PostgreSQL row-level policies. The optional Cloudflare guest inquiry endpoint can replace the inquiry Formspree endpoint after hosted verification.

- [Supabase setup](SUPABASE-SETUP.md) and [authentication](AUTHENTICATION.md)
- [Database schema](DATABASE-SCHEMA.md) and [security testing](SECURITY-TESTING.md)
- [Manager guide](ADMIN-GUIDE.md), [free-tier limits](FREE-TIER-LIMITS.md) and [backup and restore](BACKUP-AND-RESTORE.md)

See the [V4 repository audit and delivery status](docs/V4-AUDIT.md) and [Google OAuth setup](GOOGLE-OAUTH-SETUP.md) for the staged customer onboarding rollout.

The Manager route review uses a bundled projection of [GeoNames postal codes for Slovenia](https://download.geonames.org/export/zip/SI.zip),
distributed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The 2026-12-21 snapshot contains postal codes and postal locality names only.
Review flags are advisory because settlements and postal locality names can differ.
The inquiry map also uses rounded town locations for [Maribor](https://www.geonames.org/3195506/) and
[Murska Sobota](https://www.geonames.org/3194648/) from [GeoNames](https://www.geonames.org/) under CC BY 4.0.

### European inquiry directory

The inquiry form uses the 2026-12-28 [GeoNames postal downloads](https://download.geonames.org/export/zip/)
and [country gazetteers](https://download.geonames.org/export/dump/) under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The projection keeps postal codes
as text and rounds approximate coordinates to three decimal places. Search uses only the selected
country's static asset and does not send the search text or street address to a provider.

- **Locality and postcode:** AL, AD, AT, BE, BG, BY, CH, CY, CZ, DE, DK, EE, ES, FI, FR, HR, HU, IS,
  IT, LI, LT, LU, LV, MC, MD, MK, MT, NO, PL, PT, RO, RS, RU, SE, SI, SK, SM, TR, UA and VA.
  Source coverage varies within each country.
- **Locality and partial postcode:** GB (outward code), IE (routing key) and NL (four digits).
  Users enter or retain the full postcode themselves.
- **Locality only:** BA, GR, ME and XK. Postcodes remain manually editable.

To refresh, download the country ZIP files to a staging directory. Put the four locality-only
archives from the gazetteer in its `places/` subdirectory. Run
`python3 scripts/build-inquiry-directory.py /path/to/staging` and commit the regenerated
`public/inquiry-directory/` files. Keep the snapshot date current. The gzip files are deterministic,
load by country and are decoded by the browser. The form supports manual entry if decoding or
loading is unavailable.

### Estimated road route for inquiries and carrier quotes

Enable `PUBLIC_DZ_ROUTE_DISTANCE=true` as a Cloudflare Pages build variable and add the
routing key as a Cloudflare Pages secret named `DZ_GEOAPIFY_ROUTING_KEY`. Rebuild after setting
the variable. Both views use the same endpoint, the direction from pickup to delivery, and the
same car routing profile. If the published locality is corrected by a manager, the carrier sees
the estimate for the corrected route. The map draws the route geometry and displays the
estimated kilometers and driving time when supplied by the provider. The finder requests the road route only after a listing is selected. The estimate
uses the passenger-car profile, so carriers can still price their own vehicle-specific route.

The endpoint sends only two rounded locality coordinates to Geoapify. It does not send street
addresses, user identifiers, or inquiry references. Successful results are cached at the edge for
one day. The browser does not guess road kilometers when the provider is unavailable, the route
is local to a single approximate point, or the locality cannot be resolved. The form and quoting
remain usable. Use a provider key on the free tier or with an explicitly approved spending limit.
Before activation confirm the provider disclosure and, if needed, set a Cloudflare rate limit
for POST requests to `/api/route-distance` to protect the quota. Disable the public build variable
to hide the estimate, and remove the secret to stop server requests.

For a read-only production check, send a JSON POST with two synthetic locality
coordinates to `/api/route-distance` and the matching site Origin header. Check
the deployed commit and `dist/_routes.json` if it returns an empty 405. A 503
with `routing_not_configured` points to the production secret binding,
`routing_key_rejected` to upstream authentication, and
`routing_rate_limited` to the provider quota. These codes omit upstream response bodies
and credentials. Confirm the estimate in the inquiry and in an authorized offer
view before treating the rollout as verified.
