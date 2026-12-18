# Templates

`project/` contains one example of every per-project file. Copy the files you need into
`projects/<slug>/`, keep the `$schema` line for editor validation, and run `pnpm kb:validate`.

Rules: unknown facts stay `null`; every fact carries a `verificationStatus`; prices and
availability always have dates; plot, construction, carpet, built-up and super built-up areas
are separate fields and must never be derived from one another. Template values are examples,
not company data.
