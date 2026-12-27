# Day 6 · Incident workspace

## Explore a simulated failure

Open the server root to see all incidents. Select checkout, orders or the pipeline, then select a signal to read the observation behind it. The rule cites both ends of each match. The score measures citation coverage. Even a score of 100 leaves room for another explanation. Export downloads the selected record as JSON.

The web build assembles examples from the same simulation, correlation and grounding functions as the API. Example hypotheses are written by hand. Opening a demo never creates records or calls a model.

Use **All incidents** to return to your filters, or cycle through incidents with the arrows. **Replay** steps through the latest six observations in order. Each group of dots represents one event. The spacing and pulse heights are illustrative. Use the displayed values and UTC timestamps for measurements. Select a peak to inspect the observation. On fine pointers the custom cursor responds to clickable controls. Reduced motion keeps the system pointer and removes decorative animation.

On the overview, **Check project** accepts [public CI links and local test reports](../../README.md#check-your-project). The contours on incident cards are decorative. Open a card for the recorded observations.

## Work with private data

Open **Workspace access** and enter an operator or reviewer token. In a development environment without credentials, continue with the field empty. Tokens stay in memory and travel in the Authorization header. Sign out or refresh to clear the session.

Operators can create incidents, attach observations with optional JSON metadata, change status, request correlation and propose recommendations. Configured investigations require confirmation. Reviewers can inspect evidence and record a reason for one final decision. See [review roles](../architecture/review.md).

## Live updates

The client subscribes to `GET /api/v1/incidents/:id/stream` using fetch so the token stays out of the URL. Each change appends an audit record. The stream sends a snapshot revision on connection, samples the count every three seconds and emits only changes, with a heartbeat every twenty seconds. The dashboard refreshes the selected incident on a snapshot and reconnects with backoff. Switching incidents aborts the old subscription. The count is a change signal. Many updates can appear together. Polling costs one database query per subscriber per interval.

## Verification and references

Chrome on Windows loaded the built dashboard, switched simulations and expanded evidence at desktop and phone widths. The integration suite exercised the bearer challenge, SSE subscription, a real incident mutation and reader cancellation. The API suite reached 75 integration tests.

- [Vue quick start](https://vuejs.org/guide/quick-start)
- [Vite](https://vite.dev/guide/)
- [Tailwind with Vite](https://tailwindcss.com/docs/installation/using-vite)
- [NestJS server-sent events](https://docs.nestjs.com/techniques/server-sent-events)
