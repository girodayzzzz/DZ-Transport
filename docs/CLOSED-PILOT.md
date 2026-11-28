# Closed pilot

The pilot exercises the existing no-payment offer and assignment workflow with synthetic data. It requires Cloudflare Access in addition to Supabase Auth. Verify the Access policy before enabling interactive endpoints. Supabase row-level security and the administrator MFA requirement apply within the pilot.

## Cloudflare and Supabase setup

1. In the existing `dz-transport` Pages project, verify the repository, production branch `main`, and its public `DZ_SITE_MODE=preview` setting. For the pilot, allow the intended review branch (for example, `codex/closed-pilot`) in preview branch controls. Enable Pages preview access in Settings → General and limit the Access policy to authorized testers. Verify in a signed-out browser that both the branch alias and commit-specific preview are gated, including form API paths. An unlisted URL or a noindex directive does not secure the pilot. [Cloudflare Pages preview access](https://developers.cloudflare.com/pages/configuration/preview-deployments/#customize-preview-deployments-access)
2. Copy the stable branch alias from the resulting deployment. The code expects the normalized branch name, for example `https://codex-closed-pilot.dz-transport.pages.dev` for `codex/closed-pilot` or `https://codex-production-portal-readiness.dz-transport.pages.dev` for `codex/production-portal-readiness`. Confirm the actual URL in Cloudflare after deploying. Use it as `SITE_URL` and `DZ_SITE_ORIGIN` in the **Preview** scope. Use `BASE_PATH=/`, `NODE_VERSION=24`, `DZ_SITE_MODE=pilot`. Pages injects `CF_PAGES` and `CF_PAGES_BRANCH` automatically. The build checks the branch and origin. The production mode still requires all approved legal settings.
3. Reuse the authorized DZ Transport Supabase project. Verify migration history through 013 and compare `PUBLIC_SUPABASE_URL` and `SUPABASE_URL` with that project. In Preview configure `PUBLIC_SUPABASE_PUBLISHABLE_KEY` and the protected `SUPABASE_SECRET_KEY`. Set `PUBLIC_DZ_PORTAL`, `PUBLIC_DZ_MANAGER`, `PUBLIC_DZ_PARTNER` to `true`. Set both build flags `PUBLIC_DZ_GUEST_INTAKE` and `PUBLIC_DZ_GUEST_PARTNER_INTAKE`, plus runtime flags `DZ_GUEST_INTAKE` and `DZ_GUEST_PARTNER_INTAKE`, to `true`. Set the public Turnstile key, its matching protected secret and the protected network-hash secret. Verify the widget allows the exact alias hostname. Use the alias consistently for Auth and form submissions. [Pages setup](../CLOUDFLARE-PAGES-SETUP.md)
4. Verify the existing Supabase Site URL and add the pilot alias with each existing locale's exact confirmation and recovery path to the redirect allowlist. Keep the existing Site URL if it is already correct. Verify each template uses the supplied redirect, check SMTP sender configuration, and verify delivery to an authorized test mailbox. Avoid recording auth links, session data and secrets in the test notes. [Auth and redirect paths](../SUPABASE-SETUP.md#configure-urls-and-mail)
5. Keep `DZ_STRIPE_TEST=false` for this pilot and verify the database payment flag is already off using the read-only `select public.v8_available();`. If it is on, use an authorized test database with V8 disabled for the no-payment acceptance scenario. Keep Quick Deal out of this pilot and leave `DZ_STRIPE_BILLING_PURCHASE_ENABLED=false`. Leave the public Pages site and DNS as configured.

## Hosted walkthrough

| Step | Synthetic acceptance check |
| --- | --- |
| Access and device | Test the alias and API without Access, then sign in as an allowed tester. Repeat key public, Auth and portal screens on mobile in SL, EN and DE. |
| Auth | Register a test customer, receive and use the confirmation mail, sign in, request a reset and confirm the new credentials work. Record provider delivery separately from UI results. |
| Guest intake | Submit a car inquiry Murska Sobota → Maribor and a distinct carrier application. Compare both browser references to the manager details and restricted database records. Verify the application is pending and created no carrier role. |
| Account-owned transport | Submit a second inquiry in the customer's signed-in portal for the same route so it belongs to that account. Guest inquiries have no account owner and use the existing guest acceptance workflow. |
| Offer and assignment | As an approved administrator with MFA, advance the account inquiry and invite the approved carrier. The carrier submits the bid. The manager prepares and sends the customer-facing offer using the carrier quote, the customer accepts, and the manager assigns the carrier after applicable fee terms are recorded and confirmed. Check that only assignment opens the conversation. |
| Chat and roles | Send a message in each direction. An unrelated user must see neither offers nor chat, and an ordinary user and an administrator at AAL1 must be denied management functions. |
| Evidence | Record the verified preview URL, commit, reference comparison, authorization outcomes, languages and device. Remove synthetic records according to the authorized test cleanup procedure. |

## Decisions still needed before launch

- Finalize retention schedules or criteria for accounts, guest records, carrier applications, offers, chat, logs, backups and financial records. Confirm legal bases, mandatory fields and whether marketing is used.
- Confirm contract and data protection roles for carriers, Cloudflare and Turnstile, Supabase, SMTP and Stripe, including regions, subprocessors and transfer safeguards.
- Confirm when orders become binding, the authorization to collect for the carrier and discharge of the customer's debt, precontract and withdrawal disclosures, VAT and invoice corrections, cancellation fees, refund triggers, timing and responsibility, chargebacks, complaints, insurance and damage claims.
- Record the actual approval after review of all three language versions. [Production review](PRODUCTION-READINESS.md)

## Separate payments PR

Keep carrier-as-supplier terms and a separate DZ Transport commission invoice. For a known carrier, resolve the authorized connected account on the server before Checkout, validate its payment capabilities, and verify the applicable Connect configuration to identify it at payment. For separate charges and transfers, evaluate `payment_intent_data[on_behalf_of]` with the carrier's connected account. Align pre-acceptance seller disclosure, Checkout, statement, receipts and invoices. Preserve idempotency, payment webhooks and controlled release after confirmed delivery. Test refunds, transfer reversals and disputes with sandbox credentials. [Stripe merchant of record](https://docs.stripe.com/connect/merchant-of-record)

For Quick Deal, the carrier is unknown at publication. Evaluate publishing the fixed price without charging, reserving the winning carrier, showing it to the customer and then creating Checkout. Cover reservation expiry, declined or late payment, failed onboarding, duplicate acceptances and cancellation. Close an unmatched listing without a charge. A later transfer cannot retroactively set the merchant on the original charge.

## Public Auth acceptance and rollback

On the public Pages hostname, record the deployment commit and test with an authorized external mailbox. Use different browser contexts or devices for signup and link consumption. Verify receipt of confirmation mail, successful confirmation, login, receipt and use of the password reset email, login with the new password and sign-out. Open a used or expired link and verify the recovery path. Compare the resend response for eligible and unrecognized test addresses and verify Supabase's configured rate limits. With the signed-out browser, open the account URL directly. With a regular confirmed account, open the manager and carrier URLs directly. All must deny access. An approved manager must still satisfy MFA. Mark public activation as verified only after the full public test succeeds. Local mock tests do not verify provider delivery.

To pause **only new registrations**, in the DZ Transport Supabase project's Authentication settings turn off **Allow new users to sign up**. Keep the Email provider and existing authentication configuration enabled. Confirm a fresh signup is refused and an existing confirmed account can still sign in. Leave the Cloudflare portal enabled. Restore the signup setting when ready. [Supabase Auth configuration](https://supabase.com/docs/guides/auth/general-configuration)

For a faulty production build, open the DZ Transport Pages project, go to **Deployments**, and choose **Rollback to this deployment** on the last successful production deployment that passed the Auth check. Confirm the restored commit at the public URL and recheck sign-in and sign-out. Preview deployments cannot be rollback targets. For a pilot preview regression, revert the relevant change on the pilot branch and redeploy that branch, retaining Cloudflare Access. A Pages rollback leaves Supabase settings and database state as configured. [Cloudflare Pages rollbacks](https://developers.cloudflare.com/pages/configuration/rollbacks/)

## Local browser rehearsal

Run from the repository root. The fixture uses the actual built portal and form HTML. Playwright intercepts Supabase, Turnstile and the form endpoints locally. The test creates no hosted records and sends no mail.

```sh
export BASE_PATH=/ DZ_PILOT_TEST_DIR="$PWD/../dz-pilot-dist"
export SITE_URL=https://codex-production-portal-readiness.dz-transport.pages.dev
export DZ_SITE_ORIGIN="$SITE_URL" CF_PAGES=1 CF_PAGES_BRANCH=codex/production-portal-readiness
export DZ_SITE_MODE=pilot PUBLIC_DZ_PORTAL=true PUBLIC_DZ_MANAGER=true PUBLIC_DZ_PARTNER=true
export PUBLIC_DZ_CUSTOMER_ONBOARDING=true
export PUBLIC_SUPABASE_URL=https://dz-fixture.supabase.co SUPABASE_URL=https://dz-fixture.supabase.co
export PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_local_fixture
export PUBLIC_DZ_GUEST_INTAKE=true DZ_GUEST_INTAKE=true
export PUBLIC_DZ_GUEST_PARTNER_INTAKE=true DZ_GUEST_PARTNER_INTAKE=true
export PUBLIC_TURNSTILE_SITE_KEY=fixture_turnstile_key
export DZ_STRIPE_BILLING_PURCHASE_ENABLED=false
npm run build -- --outDir "$DZ_PILOT_TEST_DIR"
npm run test:browser -- --grep 'pilot build|registration, email confirmation|password recovery|signed-out account'
```
