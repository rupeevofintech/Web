## Daily market wrap

The India Markets page features the five newest daily reports. Each published report has a normal CMS blog URL, an archive entry and a sitemap entry. The publisher tracks HDFC Bank, ICICI Bank, Maruti Suzuki India and Hero MotoCorp on NSE in INR. It uses the Twelve Data daily time series and unadjusted closes.

### Activation on Vercel

Use a Twelve Data agreement covering Indian NSE end-of-day quotes, website redistribution and historical display in Rupeevo articles. Configure these **Production** environment variables after that agreement is in place.

- `MARKET_WRAP_TWELVE_DATA_KEY` is the server-side key for the publishing feed. Omitting it keeps automatic publication inactive.
- `CRON_SECRET` is the secret Vercel sends with scheduled requests.
- `SUPABASE_SERVICE_ROLE_KEY` is the server-only credential for the existing Rupeevo CMS. `SUPABASE_URL` can be supplied explicitly or read from the existing Supabase configuration file.

In Rupeevo Admin → Settings, save the existing project's Vercel **production-branch deploy hook** under `deploy_hook`. The cron endpoint writes to the CMS, then calls this hook to regenerate the static pages. Keep all keys and the hook out of public files. The publishing endpoint only writes in production. Preview builds can display already-published reports.

The schedule is 19:15 UTC (00:45 IST the following morning, subject to Vercel's scheduling window). The first run starts with the latest complete trading session. Later runs revisit the latest 15 bars to catch up on delayed data. A dated slug is unique, retries keep the same article, and a draft or an edited article is preserved. Closing dates come from the feed, including special sessions. A holiday produces no new article unless a previous session was awaiting publication.

Check the production cron logs for a 2xx response and the date returned by the publisher. The current static deployment exposes its latest report slugs in `/market-wrap-releases.json`; if a rebuild fails, the next run compares that list with the CMS and requests another build.
