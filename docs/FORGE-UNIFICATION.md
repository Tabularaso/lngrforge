# Forge Unification — engineering notes

## Version reconciliation

At mission start, the accessible GitHub branches were `main`, `build/0.3-brand-foundation`, and `feature/model-forge-autonomous`. No `build/0.4`, `build/0.7-conversational-songsmith`, or later Songsmith branch was present. The accessible local Codex workspaces contained a partial snapshot of Model Forge files, but no LNGR-FORGE Git checkout or Songsmith source tree. No Songsmith code was reconstructed from memory or assumptions.

The unified branch is based on the verified Model Forge head `2e883e31c29d8d22135906001d25c64c400cbd9b`, itself based on `build/0.3-brand-foundation` at `f20d216024bb35abf0f1bb738d0c6bce4da002af`.

## Inquiry adapter and activation boundary

`POST /api/3d-forge/inquiries` validates JSON, same-origin requests, content type, request size, contact fields, rights/privacy acknowledgements, format/delivery combinations, quantity, and reference count. It rejects invalid submissions and returns a stable reference for an idempotent retry.

The only acceptance adapter is an explicitly selected in-memory development test adapter:
- Enabled only when `NODE_ENV` is not production and `FORGE_INQUIRY_ADAPTER=memory`.
- Disabled in production and in previews without that explicit setting.
- Retains only a bounded set of random idempotency keys and generated test references in process memory; it does not retain names, email addresses, briefs, or images.
- A successful response identifies itself as `local_test_only`. It is not a customer inquiry and is never presented as delivered to LNGR-FORGE.
- Reference images remain local. The test request carries only their names, sizes, and detected types; there is no image upload or persistence.

A real inquiry intake still requires the operator to choose and configure secure storage/transport, retention and deletion policy, abuse protection suitable for the hosting provider, and treatment of actual image bytes. The route deliberately returns unavailable until that infrastructure exists. No real customer information was submitted during this mission.

## CI behavior

The branch workflow installs the committed lockfile with `npm ci`, audits that installed dependency tree, then runs TypeScript, ESLint, tests, and the Next.js production build. It does not rewrite or push the lockfile. The repository's Next.js agent rules requested the package documentation under `node_modules`; that directory was not present in the accessible workspace, so the official Next.js 16 Route Handler documentation was consulted for the route convention. The exact branch CI result remains the source of truth for build compatibility.

## Production status

No merge, production deployment, external API, new subscription, email, payment, or database change was performed. The privacy and usage text remain unreviewed internal drafts.