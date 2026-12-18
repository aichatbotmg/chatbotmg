# Widget integration (for host website developers)

Add once, before `</body>`:

```html
<script src="https://chat.mahavirgroupindia.com/widget.js" data-site="mahavir-main" defer></script>
```

The domain above is illustrative and configurable. `data-site` selects the website configuration
(it is an identifier, not a password). No other code changes are needed for future chatbot updates.

Optional attributes:

| Attribute                        | Default          | Purpose                                                |
| -------------------------------- | ---------------- | ------------------------------------------------------ |
| `data-position`                  | `bottom-right`   | or `bottom-left`                                       |
| `data-offset-x`, `data-offset-y` | `20`             | pixels; raise to clear WhatsApp/other floating buttons |
| `data-label`                     | from site config | launcher text                                          |

JavaScript API: `window.__MAHAVIR_CHAT_WIDGET__.open()` / `.close()`.

**Requirements on the host site**

- The site's exact origin(s) must be added to the website configuration by a Mahavir admin;
  otherwise the browser refuses to show the chat (`frame-ancestors`).
- If the host site has a CSP: add the chat origin to `script-src`, `frame-src` and `connect-src`.

**Behaviour:** the launcher loads immediately and is tiny; the chat UI loads only when opened, in
an isolated iframe; styles cannot leak either way; works with SPA navigation; full-screen on phones;
Escape closes; focus returns to the launcher; failures show a retry message without affecting the
host page.

**Local demo:** `pnpm dev` (port 3000) and `pnpm demo:site` (port 4000), then open
http://localhost:4000 and http://localhost:4000/spa.html.
