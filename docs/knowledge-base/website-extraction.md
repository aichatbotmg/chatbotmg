# Official website extraction strategy (Phase 2)

Source: https://mahavirgroupindia.com/ (only this domain and its `www.` variant are allowed).

1. **Discovery.** Read `robots.txt` and respect it. Use `sitemap.xml` when present; otherwise
   breadth-first crawl of same-origin links from the home page, max depth 3, max ~200 pages.
2. **Politeness.** One request at a time, ≥1 s delay, identifying User-Agent, no form submission,
   no admin/login paths, no query-string explosions. Abort on repeated 4xx/5xx.
3. **SSRF/redirect safety.** Allow-list exact hosts; resolve and reject private IP ranges; follow
   redirects only to allow-listed hosts; cap response size (5 MB) and time (15 s); only
   `text/html` and approved document types.
4. **Rendering.** Fetch HTML and parse with Cheerio. Use Playwright only for pages whose
   meaningful content is missing from the raw HTML (decided per page, recorded in the report).
5. **Cleaning.** Strip nav, header, footer, cookie banners and repeated blocks (detected by
   hashing blocks that appear on >50% of pages). Keep headings, lists, tables and link targets.
6. **Hashing.** SHA-256 of normalised text per page for duplicate and change detection.
7. **Classification.** Map pages to projects by URL, title and alias matching; tag page type
   (project, about, contact, careers, events, loan, testimonials…).
8. **Structuring.** Separate facts (names, configurations, sizes, RERA, contacts, links) from
   descriptions. Facts go to JSON/CSV drafts with `sourceUrls`, everything `unverified`.
9. **Gaps and conflicts.** Report missing fields per project and conflicting statements across
   pages (e.g. two different plot sizes) instead of choosing one.
10. **Report.** `knowledge-base/extraction-reports/<date>-website.md` + machine-readable JSON:
    pages, hashes, project mapping, extracted fields, gaps, conflicts, rendering method.

Everything extracted is **draft**. Pricing, availability, RERA, possession dates, approvals,
payment and booking terms and distances need administrative verification before publication.
The chatbot never scrapes the website during conversations. Re-imports diff against stored
hashes and create a new draft version for admin approval.

Environment note (2026-12-18): the development sandbox's shell cannot reach the website
(egress allow-list), so the crawler must be run on a machine with normal internet access, or
pages can be fetched through an approved tool and saved as raw HTML for offline extraction.
