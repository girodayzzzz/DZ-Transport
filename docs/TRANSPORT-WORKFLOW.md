# Transport workflow rollout

Apply `202612090024_carrier_route_digests.sql` after 023, followed by
`202612120025_manager_work_submitted_at.sql`. The latter adds the original
submission time to the administration queue. Verify the
linked target with `npx --yes supabase db push --remote --dry-run` before
applying it. The request page and dashboards reuse existing permissions and
record links. The migration does not subscribe any users.

For daily saved-route summaries, configure both settings on Cloudflare
Pages and redeploy after applying the migration.

| Variable | Scope |
| --- | --- |
| `PUBLIC_DZ_ROUTE_DIGEST=true` | Astro build. Enables the preference in the marketplace. |
| `DZ_ROUTE_DIGEST_ENABLED=true` | Pages Functions. Enables the digest branch in the existing email dispatcher. |

The existing job must already have `DZ_TRANSPORT_EMAIL_ENABLED=true` in
Cloudflare and in GitHub Actions, with matching `DZ_TRANSPORT_EMAIL_JOB_TOKEN`
values. Reuse the existing Resend sender, API key and Supabase service
configuration. No new GitHub workflow or secret is needed. The carrier
opts in, chooses both countries and saves the search. Only loads published
after saving the preference are eligible. Emails link back to the saved
search and are limited to one successful digest per 24 hours per carrier.
To disable delivery, remove the server flag. Remove the build flag and deploy
to hide the preference.

Use existing test accounts for the four roles on the test domain. Verify
operator invitation and confirmed sign-in, quote, notification and chat,
Stripe test checkout, carrier assignment, delivery confirmation and the
affiliate calculation. Verify matching and nonmatching route digests with
the test inbox. Keep production credentials and customer records out of the
test environment.

To publish a completed transport on the homepage and its service page,
add an approved entry to `config/transport-cases.json` with `approved`,
`service`, `route`, `cargo` and `outcome`. The latter three values are
arrays in Slovenian, English and German order. Use actual completed work and
generalised routes. The section stays hidden until an approved entry exists.

## Inquiry journey rollout

Apply `202612120027_inquiry_journey.sql` after
`202612120026_marketplace_publication.sql`. Existing records keep their
links and publication states. The customer form uses the existing guest
intake flags and sends the Supabase session to the same endpoint when a
confirmed account is signed in. Pages Functions need the existing
`SUPABASE_PUBLISHABLE_KEY` setting to verify that session. Manager mail
and the first marketplace offer use the existing transport email worker
and Resend settings. The manual route alert uses the same carrier opt-in
and saved search as the route digest preference. It previews the current
eligible count and queues each carrier at most once per listing. Queueing
is recorded separately from delivery.

Manager metrics group ordinary inquiries by submission time for the
chosen rolling period. Average times use recorded publication and
marketplace offer timestamps and show the sample size next to the
number of submissions. A confirmed order counts as an acceptance.
Historical publication timestamps are used where available. A prior
publication with no recorded timestamp cannot be reconstructed.

In Codespaces, after review, check the branch and database before merging.

```bash
git fetch origin
git switch --detach origin/codex/complete-inquiry-journey
npx --yes supabase login
npx --yes supabase link --project-ref hgnwrtqpjxhidzeemaqb
npx --yes supabase db push --remote --dry-run
```

Review the pending versions. Once approved, apply and verify the
migration before merging to `main`, because Cloudflare Pages deploys
the application automatically after the merge.

```bash
npx --yes supabase db push --remote
npx --yes supabase db push --remote --dry-run
```

No new Cloudflare secret or scheduler is required. With email enabled,
the existing scheduled transport email worker starts draining journey
events when the new Pages build is deployed. If the worker is disabled,
jobs stay queued within their existing delivery window. For rollback,
restore the last working Cloudflare build while leaving the database
and inquiries intact.

## Platform notifications and offer history

Apply `202612120028_offer_notifications.sql` after
`202612120027_inquiry_journey.sql`. The notification bell polls the same
Supabase inbox as the history view. The chat badge counts only unread
private messages. Existing notifications keep their read state. Legacy
offer notices with an unambiguous original bid gain a direct offer link.
Other legacy notices retain their request link.

The notification link identifies a record. Supabase verifies the
signed-in user's role and ownership before returning private data. A
carrier who bid on a closed listing can still see their own offer and
the listing's status. Public visitors and unrelated accounts cannot
retrieve that closed record. This change does not require a new
Cloudflare variable, secret, queue, or e-mail provider setting.

Verify the linked database and migration plan in Codespaces before
merging to `main`.

```bash
git fetch origin
git switch --detach origin/codex/offer-notification-hub
npx --yes supabase login
npx --yes supabase link --project-ref hgnwrtqpjxhidzeemaqb
npx --yes supabase db push --remote --dry-run
```

Review the pending migration versions. After approval, apply them and
check that the list is empty before merging, because Cloudflare Pages
deploys automatically from `main`.

```bash
npx --yes supabase db push --remote
npx --yes supabase db push --remote --dry-run
```

Verify an offer notification through the bell, through sign-in, and
from the history. Check the separate chat badge and carrier views.
If the application needs a rollback, restore the previous Cloudflare
deployment and retain the migration and notices in Supabase.
