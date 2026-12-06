# Agent Guide: Infographics

Use Pages Arcana infographics for structured visual explainers, comparison posters, architecture flows, and metric spotlights without JavaScript or raw SVG.

## Recommended Techniques

1. **Grid & Flexbox layouts in CSS:** Build multi-column visual blocks, comparison cards, and stepped process flows using CSS Grid (`display: grid`), borders, soft gradients (`linear-gradient` without `url()`), and high-contrast typography.
2. **Pre-rendered raster visuals:** When a diagram or illustration requires curves or rich artwork, render it server-side/locally to PNG or WebP (within 2 MiB total / 8 images per page), upload with `pages.upload_asset`, and reference via `asset://<assetId>`.
3. **Quantitative bars & badges:** Combine `<pa-bar-chart>`, `<pa-kpi-grid>`, and `<pa-badge>` for crisp data callouts that adapt cleanly to mobile screens.

## Common Pitfalls to Avoid

- Do not embed inline `<svg>` — the sanitizer strips `<svg>` to prevent SVG script execution. Convert vector figures to raster PNG/WebP before uploading.
- Do not use external `https://...` image links or CSS `background-image: url(...)` — both are blocked by the isolated renderer.
