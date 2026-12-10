# Domain favicons

LogviewR shows a small icon next to each domain (NPM proxy hosts in the file list, domains in the BanviewR and fail2ban pages, the IP panel). Since **v0.17.7** the LogviewR server fetches that icon **from the site itself**. Before, the browser asked DuckDuckGo and then Google, which cannot see LAN-only domains and showed a grey placeholder instead.

🇫🇷 [Version française](FAVICONS.fr.md)

## What you get

- **LAN domains work**: `nas.home`, `grafana.lan`, an NPM host pointing to a private IP. If the LogviewR server can open the site, the real icon is shown.
- **Nothing leaves your network**: no domain name is sent to Google, DuckDuckGo or any other favicon service. The Content-Security-Policy no longer allows them.
- **Letter avatar fallback**: when a site has no usable icon, a colored letter (stable color per domain) is shown right away.

Nothing to configure. The server only needs to resolve and reach the domain: the same DNS as your browser on the LAN, or a public domain over the Internet.

## How the icon is found

For each domain, in order, stopping at the first usable image:

1. `https://<domain>/`: icons declared in the home page (`<link rel="icon">`, `rel="shortcut icon"`, then `apple-touch-icon`).
2. `https://<domain>/favicon.ico`.
3. The same two steps over `http://` when the site did not answer over https (or its certificate did not verify).

Rules:

| Rule | Value |
|---|---|
| Timeout per request | 3 s |
| Max icon size / home page size | 200 KB / 256 KB |
| Redirects | 3 at most, within the same base domain only (last two labels: `home32.example.fr` may redirect to `nextcloud.lan.example.fr`) |
| Accepted formats | ICO, PNG, JPEG, GIF, WebP (checked from the file content), SVG when declared `image/svg+xml` |
| TLS | certificates are verified; a site whose certificate fails (self-signed) is retried over `http://` |
| Cache (server memory) | 7 days when an icon was found, 1 day when none was; 1000 domains and 20 MB max (oldest dropped first); emptied on restart |

The browser keeps one request per domain per page load, shared by every icon on the page.

## API

`GET /api/favicon/:domain` (JWT `Authorization: Bearer`, 120 requests per minute).

`:domain` must be a plain hostname: no scheme, port, path or IP address.

```json
{ "success": true, "result": { "ok": true, "domain": "nas.home", "dataUri": "data:image/png;base64,iVBOR..." } }
```

- `dataUri` is `null` when the site has no usable icon.
- An invalid hostname answers `{ "success": true, "result": { "ok": false, "error": "Invalid domain" } }`.
- The icon comes back as a `data:` URI rather than a raw image, because an `<img>` tag cannot send the Bearer token.

The route is also listed in the OpenAPI spec (`/api/docs/openapi.json`, tag **Favicons**).

## MCP tool `favicon_get`

Other tools (MyServices dashboard, AI agents) can reuse the same icons and cache through the MCP server, read-only:

| Parameter | Type | Limit |
|---|---|---|
| `domains` | `string[]` | 1 to 50 |

```json
{ "favicons": [ { "domain": "nas.home", "dataUri": "data:image/png;base64,..." }, { "domain": "bad host", "dataUri": null, "error": "Invalid domain" } ] }
```

See [MCP Server](MCP_SERVER.md) for tokens and transports.

## Security notes

This feature makes the LogviewR server open URLs, so it is kept narrow:

- authenticated users only, rate limited;
- hostname only: the path (`/`, `/favicon.ico`, or an icon link of the same site), port and method (GET) are fixed by the server;
- redirects and icon links to another base domain, or to a non-default port, are ignored;
- the resolved address is checked at connect time (v0.17.9): a domain that resolves to the LogviewR host itself (loopback), a link-local address (such as the cloud metadata `169.254.169.254`) or multicast is refused, so DNS rebinding cannot reach them either; LAN addresses stay allowed;
- only images are returned, never the HTML page or another response body;
- an SVG icon comes back as a `data:image/svg+xml` URI: show it with `<img src>` (scripts never run there), never inline it into the page HTML.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| Letter avatar for a LAN domain that has an icon | The LogviewR server (or its container) does not resolve the name: check the DNS used by Docker (`dns:` in docker-compose) |
| Letter avatar only for a site on a custom port | Ports are not supported: only the default 80/443 are tried |
| An icon changed but the old one is still shown | Server cache (up to 7 days): restart LogviewR to empty it |
