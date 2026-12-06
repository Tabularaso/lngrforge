# Songsmith AI integration (preview)

## Runtime configuration

The provider is disabled unless `SONGSMITH_AI_ENABLED=true` and a server-only `GROQ_API_KEY` are both present. `SONGSMITH_AI_MODEL` defaults to `openai/gpt-oss-120b`. Never use a `NEXT_PUBLIC_` prefix for the key. If the feature is not configured or the provider fails, the existing rule-based Songsmith remains available and the response identifies that mode.

The browser sends an AI request only after the visitor checks the explicit Songsmith AI option. The API forwards the current message, at most eight prior turns, the bounded brief and existing drafts to Groq. It has no tools, database, mail transport, ACE integration or payment path. The SMTP inquiry endpoint remains a separate explicit customer action.

## Guardrails and known limits

- Provider URL is fixed to Groq's HTTPS Chat Completions endpoint; model ID is configurable.
- Provider credentials never enter the client bundle or logs.
- Requests are same-origin only, input and response sizes are bounded, model output is schema-validated, output is capped at 1,800 completion tokens, and the request times out after 15 seconds.
- A process-local limiter allows five calls per source key per 15 minutes. Vercel serverless instances do not share this in-memory state, so this is not a global spending ceiling.
- No hard provider/account spend cap is established by this code. Before enabling for public customers, configure and verify a hard provider-side spend/usage cap or provide an approved shared atomic limiter. Neither is silently provisioned here.
- Preview fallback is safe when no key is set, but the AI path has not been tested with a real provider response.
- The privacy page remains explicitly a pre-release draft. The operator must verify the Groq account's retention controls, applicable agreements and legally sufficient customer information before enabling AI for real customer data.

## Provider comparison (6 December 2026)

| Candidate | Published API price (USD / 1M tokens) | Notes |
|---|---:|---|
| Groq `openai/gpt-oss-120b` | $0.33 input / $0.71 output | Direct endpoint, JSON-schema support, no provider routing layer. Recommended for a synthetic pilot; Songsmith German/lyrics quality remains unmeasured. |
| Groq `openai/gpt-oss-20b` | $0.17 input / $0.36 output | Lower-cost, fast candidate, but creative quality has not been tested. |
| Gemini 3.8 Flash | $0.75 input / $3.75 output, standard paid tier through 31 Dec 2026 | Google states paid-tier data is not used to improve products; free-tier terms differ. EEA terms, project billing and an additional provider-specific adapter would need review. |
| OpenRouter Free | $0 inference price for eligible free variants | 50 requests/day unless the account has bought credits; multiple providers/routing and no plan budgets make it a poor fit for this public, cost-sensitive MVP. |

Illustrative estimate only: 12 turns totaling 30,000 input tokens and 12,000 output tokens at the listed Groq 120B rates cost about **$0.0184** (excluding tax, retries and exceptional provider handling). At the request cap of 1,800 output tokens on every one of 12 turns, with the same assumed input, about **$0.0255**. Actual token use must be measured from a synthetic pilot. These are not guarantees or configured spending limits.

## Environment variables

Set only in the hosting provider's server-side Preview environment after the operator has approved provider use and configured spending controls:

```text
SONGSMITH_AI_ENABLED=true
SONGSMITH_AI_MODEL=openai/gpt-oss-120b
GROQ_API_KEY=
```

Do not enable `SONGSMITH_AI_ENABLED` for Production until data-protection review and an effective global spending limit have been verified.
