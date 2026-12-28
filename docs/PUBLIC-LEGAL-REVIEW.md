# Public deployment and legal review

Reviewed on 28 December 2026 against `main` at `6fb0067`.

## Deployment

- The home, transport inquiry, contact, privacy, terms and cookie pages returned HTTP 200 in Slovenian, English and German. The live inquiry still displayed step 1 of 6 in all languages and the live home descriptions still listed Slovenia separately. Responses from the public custom domain reported `CF-Cache-Status: DYNAMIC`. These responses differ from the merged four-step form and the Europe-wide home copy.
- The [GitHub Pages workflow on the merge commit](https://github.com/girodayzzzz/DZ-Transport/actions/runs/52173022330) succeeded. The Cloudflare production commit and build logs were unavailable for inspection. The cause of the mismatch is unconfirmed.
- Check **Workers & Pages → dz-transport → Deployments → Production**. Compare the active commit with the expected commit on `main` and inspect the first failure in the newest unsuccessful production build, if present. Verify that the project uses `girodayzzzz/DZ-Transport`, the production branch is `main`, the output directory is `dist` and it serves `dz-transport.eu`. Compare the settings against [the repository setup](../CLOUDFLARE-PAGES-SETUP.md). After owner-approved deployment, confirm that all three inquiry pages show four steps and the map without creating live inquiries.

## Browser storage and recipients

A fresh Chromium profile inspected the live Slovenian home, cookie page and initial inquiry. Across these passive visits no cookies, local or session storage keys, or third-party network attempts appeared. Eighteen public HTML requests returned no `Set-Cookie` header and showed no Cloudflare Insights beacon in the HTML. This does not measure storage or requests after sign-in, a completed Turnstile challenge, or checkout.

| Flow | Evidence in application | Runtime verification scope |
|---|---|---|
| Language and quick route | `dzt-language` in local storage and `dzt-quick-route` in tab storage. The latter is consumed by the form. | Local navigation fixtures. |
| Form and receipt | `dzt-inquiry-recovery` and `dzt-inquiry-auth-draft` store tab-local inputs for up to 15 minutes. `dzt-confirmation` has a 30-minute display limit. Stored entries may remain until read, removed or the tab ends. | Pilot intake fixtures. On the new form Turnstile loads at review, before submission. |
| Session and return targets | The `dz-sb-…-auth-token` browser entry is paired with an HTTPS `__Host-` browser-session marker for ordinary sign-in. Remembered sign-in uses a seven-day expiry with no session marker. Sign-out clears sign-in state. Return and PKCE values use tab storage. | Local sign-in and Google redirect fixtures. No live login or payment was performed. |
| Filters and sort | `dz-marketplace-filters:…` stores load filters by account in local storage. `dz-offer-sort:…` stores sorting in the tab. | Existing portal fixtures. |
| Analytics | The repository's Cloudflare Insights flag and token are disabled. The live passive check did not detect the script. | The Cloudflare injection setting still requires owner verification. Assess non-essential storage and tracking before activation. |

The approved site configuration confirms Cloudflare Pages, Turnstile, the Supabase primary region in Ireland and Gmail SMTP for Supabase Auth. Code supports Google sign-in, Resend notification delivery and Stripe carrier billing under separate controls. Resolve exactly which of those optional services are enabled in production. Review each provider's role, the entities and countries actually processing data, and any safeguards for transfers outside the EEA. Keep the Stripe transport test flow separate from live carrier subscriptions when documenting recipients and payments.

## Purpose and legal-basis review

This table is for owner review under GDPR Article 13. Use the actual controller–recipient roles, necessity of the data and scope of the relationship before treating a candidate basis as approved public wording. The existing public approval reference has not been changed.

| Purpose | Data and likely recipients to verify | Candidate basis and consequence to confirm |
|---|---|---|
| Account, signup and safety | Email, profile, roles, session, sign-in or abuse signals. Supabase, confirmation-email service and Cloudflare. Google only when chosen. | Account delivery or requested pre-contract steps where necessary. Document the legitimate interest and balancing for abuse controls. Missing verified email prevents normal account use. |
| Inquiry and carrier application | Contact, route, cargo, preferences, or carrier capacity and business details. Intake providers, authorised reviewers and relevant carriers. | Requested pre-contract steps where the person is a prospective contracting party. Assess the separate basis for company representatives and optional public profiles. Required shipment details are needed to prepare a quote. |
| Offer, publication and transport | Offers, public summary, agreement, assignment, private messages, contact and proof of delivery. Relevant platform staff and authorised transport participants. | Separate platform coordination from the carrier’s own contract. Establish which disclosure is necessary before publication and after assignment. Missing required details can prevent publication or booking. |
| Support, notifications and claims | Case reference, messages and evidence, delivery status and email metadata. Support staff, the relevant contracting party and enabled delivery provider. | Confirm contractual necessity or applicable legitimate interests and safeguards for claims and operational notices. A missing reference can make records harder to find. |
| Billing and financial records | Stripe reference, subscription, amount, payment or refund status and accounting records. Stripe where enabled, authorised staff and accounting recipients. | Performance of the relevant payment or subscription agreement where applicable. Identify the specific legal obligation for financial records. |
| Optional marketing | Email and separately recorded marketing choice. Enabled communications provider if used. | Separate withdrawable consent. Refusal should not prevent submitting an inquiry. |

## Retention and deletion

| Record | Current public wording | Implementation evidence and decision |
|---|---|---|
| Inquiry without an order | 90 days from closure | Private manual cleanup exists for archived terminal records with no order or payment. Confirm that the archive timestamp is the applicable closure date and that an operator actually runs the process. |
| Rejected or withdrawn carrier application | Six months from closure | Confirm the closure timestamp and a repeatable cleanup procedure. |
| Account | While in use, subject to deletion requests | Check request access, identity confirmation, resolution and exceptions in the account-deletion workflow. |
| Completed transport | Three years after closure for basic agreement and performance data | The inquiry cleanup excludes booked shipments. Define the allowed fields, starting event and holds for separate cleanup. |
| Messages | Twelve months after transport closure | Confirm treatment of private transport chat, support threads and messages subject to a dispute hold. |
| Delivery evidence and uploads | No separate verified period in the current text | Agree the period and remove storage objects only when the related retention rule and holds allow it. |
| Dispute or complaint | Until resolution and afterwards as needed for the particular claim or law | Confirm how holds are applied, reviewed and removed. |
| DZ Transport VAT invoices in scope of Article 86 ZDDV-1 | At least ten years after the end of the relevant year | Confirm the record type and statutory rule with the accountant. Carrier transport invoices are a distinct category. |

The following read-only query describes the candidates of the existing archive cleanup. Run it on an isolated database. It returns counts, includes no records from an open inquiry, and excludes any inquiry with an order or payment. It is not a general retention policy or permission to delete.

```sql
select count(*) as archived_unbooked_candidates
from public.transport_inquiries i
where i.archived_at < now() - interval '90 days'
  and i.status in ('completed', 'cancelled')
  and not exists (select 1 from public.transport_orders o where o.inquiry_id = i.id)
  and not exists (select 1 from public.transport_payments p where p.inquiry_id = i.id);
```

Open disputes or complaints outside this general order relationship require a separate check before approving any cleanup. The read-only query was exercised in an isolated PostgreSQL-compatible fixture. One of six synthetic records matched and all six remained. No deletion or production database operations were performed.

## Decisions for the owner

- Confirm the lawful basis and mandatory fields for each purpose, the production providers and transfer disclosures, and the practical deletion process. Retain the existing approval reference until an actual new approval is granted.
- Confirm cancellation charges and refund rules, who decides the outcome and the customer's communication channel. Confirm the recognised IRPS provider or the appropriate public statement under ZIsRPS, as applicable. The former EU ODR portal has been discontinued.
- Before enabling real transport payments, confirm how the customer sees the carrier's identity and trader status, complete price with applicable taxes and mandatory charges, and terms for a binding booking. The recap uses the existing offer snapshot. Existing data does not attest a legal trader declaration or guarantee that every historical offer has complete terms. For dated carriage of goods, review the statutory conditions for any withdrawal exception. Review claims and reservations for international road carriage where CMR applies. Quick Deal still needs a separate decision on carrier identification before a binding paid order.
- Release only after the owner has reviewed the content, checked Cloudflare and approved deployment. The PR contains no schema changes or production settings. Automated retention and any new capture of legal declarations require separate design and approval.

## References

- [Informacijski pooblaščenec, cookies and similar tracking technologies under ZEKom-2](https://www.ip-rs.si/fileadmin/user_upload/Pdf/smernice/SMERNICE%20O%20UPORABI%20PI%C5%A0KOTKOV%20IN%20PODOBNIH%20SLEDILNIH%20TEHNOLOGIJ_2023.pdf)
- [EUR-Lex, GDPR Article 13](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng)
- [PISRS, ZVPot-1](https://pisrs.si/pregledPredpisa?id=ZAKO7054)
- [GOV.SI, consumer ADR](https://www.gov.si/teme/izvensodno-resevanje-potrosniskih-sporov/)
- [EUR-Lex, discontinuation of EU ODR](https://eur-lex.europa.eu/eli/reg/2024/3228/oj/eng)
