# Talks

Privacy-first anonymous forum. No accounts. No tracking. No logs.

## Setup

1. Clone the repo
2. Copy `worker/wrangler.toml.example` and fill in your own values
3. Run `wrangler secret put` for all secrets
4. Deploy with `wrangler deploy`

## Secrets Required
- SUPABASE_URL
- SUPABASE_SERVICE_KEY
- JWT_SECRET

## Stack
- Cloudflare Workers (backend)
- Cloudflare Pages (frontend)
- Supabase (database)
