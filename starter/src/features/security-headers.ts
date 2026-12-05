/**
 * The headers every site and app sends in production, wherever it's served from (next.config.ts, the Caddyfile,
 * Cloudflare's _headers, vercel.json). The enforced ones can't break a page. The strict policy is report-only: the
 * browser console lists everything it would block, which is what to allow before enforcing it (docs/deploy.md).
 */
export const securityHeaders: readonly (readonly [string, string])[] = [
	// No includeSubDomains: a client's other subdomains may not have HTTPS.
	['Strict-Transport-Security', 'max-age=31536000'],
	['X-Content-Type-Options', 'nosniff'],
	['Referrer-Policy', 'strict-origin-when-cross-origin'],
	['X-Frame-Options', 'SAMEORIGIN'],
	['Content-Security-Policy', "object-src 'none'; base-uri 'self'; frame-ancestors 'self'"],
	[
		'Content-Security-Policy-Report-Only',
		"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-src 'none'; form-action 'self'",
	],
];

export const securityHeadersDoc = (api: boolean): string => `## Security headers

In production, every page is sent with headers that tell browsers to be strict: HTTPS only, no guessing file types,
no framing by other sites, and no plugins or \`<base>\` tricks. They can't break a page.

One more is only reported: \`Content-Security-Policy-Report-Only\`, a policy that allows nothing but this site's own
files. Open a deployed page with the browser console showing: it lists everything that policy would block, like an
analytics script, a font from elsewhere, or an inline script. Add the sources the site really needs to it, check
again, then move its rules into \`Content-Security-Policy\`. That's what stops injected scripts from running.

They're set where the app is served: \`next.config.ts\` for Next.js, the \`Caddyfile\` on our server, and the deploy
workflow for Cloudflare and Vercel.${api ? ' The API sends a stricter set of its own, from `Program.cs`: it only ever answers with JSON.' : ''}
`;
