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
