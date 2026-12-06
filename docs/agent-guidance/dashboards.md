# Agent Guide: Dashboards

Use Pages Arcana dashboards for KPI summaries, operational snapshots, sprint/milestone scorecards, and comparative breakdowns.

## Recommended Structure

1. Header with clear title, observation window, and `<pa-badge>` status indicator.
2. Top-line KPI strip using `<pa-kpi-grid columns="3">` or `columns="4"` with `<pa-metric>`.
3. Pure-CSS quantitative breakdown using `<pa-bar-chart>` and `<pa-bar>`.
4. Detailed breakdown in a semantic `<table>` with `<thead>` and `<tbody>`.
5. Explicit limitations or `NOT_MEASURED` callout using `<pa-callout tone="warning">`.

## Example Fragment

```html
<header>
  <h1>Weekly Service Health <pa-badge tone="success">Healthy</pa-badge></h1>
  <p>Observation window: 2026-12-01 to 2026-12-06 (synthetic pilot data).</p>
</header>
<pa-kpi-grid columns="3">
  <pa-metric label="Availability" value="99.94%" delta="+0.04%" tone="positive"></pa-metric>
  <pa-metric label="p95 Render Latency" value="14 ms" delta="-3 ms" tone="positive"></pa-metric>
  <pa-metric label="Revocation Success" value="100%" delta="0 leaks" tone="positive"></pa-metric>
</pa-kpi-grid>
<pa-bar-chart title="Artifact Distribution">
  <pa-bar label="Dashboards" percent="40" display="40%"></pa-bar>
  <pa-bar label="Reports" percent="30" display="30%"></pa-bar>
  <pa-bar label="Infographics" percent="15" display="15%"></pa-bar>
  <pa-bar label="Prototypes" percent="15" display="15%"></pa-bar>
</pa-bar-chart>
```
