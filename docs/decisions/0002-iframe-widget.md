# 0002: iframe-based widget with a vanilla JavaScript loader

**Context:** The host website is built and hosted by another developer on an unknown stack.
**Decision:** A dependency-free `widget.js` renders a launcher in a shadow root and lazily loads
`/embed/[site]` in an iframe. Messages are versioned and checked by origin and source.
The shadow root is `open`: `closed` adds no real security (host JS controls the page) and blocks
automated and assistive tooling; this was found during e2e testing.
**Alternatives:** inline React bundle (style/JS conflicts), Web Component without iframe (no
isolation of app code and CSP).
**Consequences:** stable integration URL; per-site `frame-ancestors`; host CSP may need entries.
