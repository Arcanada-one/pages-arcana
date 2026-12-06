# Agent Guide: Static UI Prototypes

Use Pages Arcana prototypes to share layout mockups, navigation flows, state comparisons, and interactive-free design reviews.

## Recommended Techniques

1. **Zero-JS disclosure interactions:** Use native HTML `<details>` and `<summary>` elements to provide collapsible panels, FAQ sections, or expandable state inspectors without a single line of JavaScript.
2. **Multi-state visual frames:** Present distinct UI states (empty, populated, error, loading) side by side in CSS Grid cards using semantic `<div>`, `<section>`, `<header>`, and `<pa-badge>` elements.
3. **Avoid `<form>` / `<input>` / `<button>`:** The isolated renderer strips form controls to prevent credential phishing on shared links. Represent clickable controls visually with styled `<span class="btn-mock">` or `<a href="#section-id">` anchor jumps.
4. **Private review first:** Share prototypes privately with the owner (`/p/<pageId>`) during iteration; enable revocable unlisted links only when ready for stakeholder review, and revoke after sign-off.
