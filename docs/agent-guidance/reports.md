# Agent Guide: Analytical Reports

Use Pages Arcana reports for executive briefings, audit summaries, postmortems, research notes, and evidence-backed status updates.

## Recommended Structure

1. Executive summary inside `<pa-callout tone="info" title="Executive Summary">`.
2. Key findings section with structured `<h2>`/`<h3>` headings and data `<table>` rows.
3. Chronological evidence or action log using `<pa-timeline>` and `<pa-milestone>`.
4. Supporting raster charts uploaded via `pages.upload_asset` and embedded with `<figure><img src="assets/chart.png" alt="..."><figcaption>...</figcaption></figure>`.
5. Explicit scope limits and open risks at the end.

## Formatting Tips

- Use `max-width: 72ch` on narrative paragraphs for comfortable reading.
- Keep inline CSS minimal and avoid `@import`, `@font-face`, or `url(...)`.
- Cite source timestamps next to every metric so readers can distinguish measured values from targets.
