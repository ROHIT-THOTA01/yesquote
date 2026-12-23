# YesQuote

Ask Claude for a quote, check it, send a link, get a yes. There is no AI in this app and no AI key.

## Put it online (your accounts)
1. **Database:** create a free project at neon.com and copy the Postgres connection string.
2. **Code:** create a GitHub repository and push this folder:
   `git init && git add . && git commit -m "YesQuote" && git branch -M main`, then add your remote and `git push -u origin main`.
3. **Hosting:** on render.com choose New > Blueprint and pick the repository. When asked, set
   `DATABASE_URL` (from Neon), `DEMO_EMAIL` and `DEMO_PASSWORD` (the test login you will submit).
4. Open the Render URL and log in with the demo account.

The free Render service sleeps after 15 minutes without traffic and takes about a minute to wake.
Open the site just before recording. To avoid reviewers hitting a sleeping app, switch the service
to the Starter plan ($7/month).

## Connect Claude (send these steps with your submission)
1. Open the app, create an account (or use the test login) and expand **Connect Claude**.
2. In Claude, open the connector settings and choose **Add custom connector**.
3. Name it `YesQuote` and paste the URL shown in the app. Free Claude plans allow one custom connector.
4. Ask: "Create a quote for Priya: logo design 15000 rupees and business cards 2500 rupees, 18% GST, valid 2 weeks."
5. Open the app, edit the quote, publish it, open the client link in a private window and accept it.
6. Ask Claude: "Which quotes are still waiting? Write a follow-up message."

The connector URL contains a secret key. Don't show it in your video or share it publicly.
Reviewers can create their own account instead of sharing yours.

## How it works
- `src/mcp.js`: four actions for Claude (create, list, get, update). Claude cannot publish.
- `src/app.js`: web pages, client acceptance, view counting.
- `src/quotes.js`: validation, totals, rules (accepted quotes are locked).
- `src/auth.js`: password hashing and signed session cookies.

## Run locally
`npm ci`, then `DATABASE_URL=... SESSION_SECRET=anything npm start`. Tests: `npm test` with the same
`DATABASE_URL` (use a throwaway database, as tests add rows).

## Known limits of this first version
No online payment, email sending, password reset or connector key reset. The connector uses a secret
URL rather than OAuth sign-in. View counts can include repeat opens by the same client.
