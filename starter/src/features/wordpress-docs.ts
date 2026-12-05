import type { Context } from '../context.ts';
import type { WordpressApp, WordpressFeature } from '../model.ts';
import { wordpressFeatures, wordpressFeaturesFor } from '../wordpress.ts';
import { wordpressPaths } from './wordpress.ts';

// What someone setting up each plugin has to know; the rest is in the plugin's own settings.
const pluginNotes: Record<WordpressFeature, string> = {
	payments:
		"Not on wordpress.org: download the zip from Przelewy24's site. Needs the shop's merchant ID and keys from the Przelewy24 panel; use its sandbox locally and on staging.",
	shipping:
		'Connect it to the Furgonetka account in its settings, then choose which carriers and parcel lockers checkout offers.',
	invoices:
		"Not on wordpress.org: download it from Fakturownia's site. Needs a paid Fakturownia account and its API key; until then, leave it off.",
	omnibus:
		'Records every price change and shows the lowest price from the last 30 days next to a discount, as EU law requires. It only knows prices from after it was turned on, so turn it on before the first sale.',
	cookies:
		'Run its wizard on each site: it scans for cookies and writes the cookie policy. Analytics waits for consent through Google Consent Mode.',
	seo: 'Set the site name and social image once; it fills in titles, descriptions and the sitemap from there.',
	forms: 'Messages go to the email address in each form. Hostings often need an SMTP plugin before email arrives.',
	analytics:
		"Connect Google only on production: Site Kit links one site to one Google account, and test traffic shouldn't count.",
	english:
		'The free version translates into one more language, products included. Each page is translated by clicking through it in "Translate site".',
};

export function wordpressDoc(
	ctx: Context,
	app: WordpressApp,
): { file: string; title: string; summary: string; body: string } {
	const paths = wordpressPaths(ctx, app);
	const chosen = wordpressFeaturesFor(app.options).filter((feature) =>
		app.options.features.includes(feature),
	);
	const plugins = chosen.map(
		(feature) =>
			`| ${wordpressFeatures[feature].label} | ${wordpressFeatures[feature].hint} | ${pluginNotes[feature]} |`,
	);
	const react = app.options.react
		? `
## React in the plugin

Interactive parts, like a product configurator, are blocks in \`${paths.plugin}/src/\`: each folder is one block,
with \`block.json\` (its name and settings), \`index.js\` (how it looks in the editor) and \`view.js\` (what runs on the
page). \`just dev\` rebuilds them as you save; \`build/\` is what WordPress loads, and isn't in git.

Use React from \`@wordpress/element\`, not \`react\`: WordPress already has it on the page, so the build leaves it out.
Add a block to a page or template in the editor, like any other block.
`
		: '';
	return {
		file: 'wordpress.md',
		title: 'WordPress',
		summary: 'how the site is put together, and adding plugins',
		body: `
| What | Where | In git? |
|---|---|---|
| WordPress | Docker locally; the hosting's install on staging and production | no |
| Plugins | listed in [\`${paths.dir}/site.json\`](../${paths.dir}/site.json) | the list only |
| Our theme | \`${paths.theme}/\`, a child theme of \`${app.options.parentTheme}\`: how the site looks | yes |
| Our plugin | \`${paths.plugin}/\`: what the site does that plugins don't | yes |
| Content: pages, products, orders, uploads | each site's database and \`wp-content/uploads\` | no |

So code moves up (dev → staging → production, through [deploys](deploy.md)) and content stays where it was written.
Features go in the plugin, looks in the theme: a new theme then doesn't lose features.

## Locally

\`just dev\` starts the site at ${paths.url}, and shows PHP's warnings and errors as they happen. Ctrl+C stops it,
containers included; the content stays for next time. wp-admin is at
${paths.url}/wp-admin: user \`admin\`, and the password is \`WP_ADMIN_PASSWORD\` in \`.env\`.

After pulling a change to \`site.json\`, run \`just wp-setup\` (with \`just dev\` stopped: it stops the site when it's
done). It adds what's missing and changes nothing else.
\`just wp-reset\` deletes the local site and starts over. Emails aren't sent from the local site.

## Adding a plugin

- **From wordpress.org**: add its slug (the last part of its wordpress.org address) to \`plugins\` in \`site.json\`,
  then \`just wp-setup\`. On staging and production, install it in wp-admin.
- **Paid, or from its maker's site**: add it to \`manual\` with its folder name and its download page (\`from\`).
  If the maker has a link that always gives the latest zip, put it in \`download\` and \`just wp-setup\` installs
  from it. Otherwise put the zip in \`${paths.dir}/downloads/\` (git ignores it) and run \`just wp-setup\`.

Prefer a free plugin from wordpress.org: it updates from wp-admin, and the client doesn't pay for it every year.

## The plugins

${
	plugins.length > 0
		? `| Feature | Plugin | Setting it up |
|---|---|---|
${app.options.shop ? '| Shop | WooCommerce | Locally the store is set up for Poland in złoty. On each site, its setup wizard asks for the address, taxes and shipping zones. |\n' : ''}${plugins.join('\n')}`
		: 'None besides WordPress itself yet. Add them as above.'
}

## Changing how it looks

Our theme is a child of \`${app.options.parentTheme}\`: it holds only what we changed, and everything else comes from
the parent. When the parent updates, what we didn't change updates with it and what we changed stays ours.${
			app.options.parentThemeFrom
				? `

\`${app.options.parentTheme}\` is a bought theme, so it isn't in git: download its zip from ${app.options.parentThemeFrom}
into \`${paths.dir}/downloads/\` before \`just setup\`. On staging and production it's uploaded in wp-admin, and it
updates there with its licence key.`
				: ''
		}

| Change | Lands in \`${paths.theme}/\` as |
|---|---|
| Colours, fonts, spacing, how blocks look | \`theme.json\`, only the values that differ from the parent |
| Moving things in the header, footer or a template | \`parts/\` or \`templates/\`, a copy that replaces the parent's |
| A layout for some pages, like "About us" | a new template in \`templates/\`, chosen per page in the editor |

Design in the **local** Site Editor (${paths.url}/wp-admin/site-editor.php): it's quicker than writing block markup
and shows the result as you go. It saves into the local database, so then:

\`\`\`sh
just theme-save
\`\`\`

moves your changes into the theme files and out of the database, and lists the files. Look at the site, then commit
them; the next deploy takes them to staging and production.

Copy only what you change. A copied template no longer gets the parent's fixes to it, so after the parent updates,
compare our copies with its new versions.

### On staging and production

The Site Editor there saves into that site's database too, and **an edited template is shown instead of ours from then
on**, so our later changes to it never appear there. To avoid that:

- Give the client a **Shop manager** account${app.options.shop ? '' : ' (or Editor)'}, not Administrator. Our plugin lets
  only administrators change templates and styles; shop managers still edit menus, pages and products.
- Make design changes locally and deploy them, not on the live site.
- Each deploy warns about templates edited on the site. To get ours back, reset them in that site's Site Editor
  (Templates → the template → ⋮ → Reset), after making the same change locally if it should stay.

Menus are each site's own: build them in that site's Site Editor (Navigation). \`just theme-save\` saves the
navigation block without a menu of its own, so it shows the site's menu. Images in the theme go in
\`${paths.theme}/assets/\`, not the media library, which other sites don't share.

### Pages

Pages are content, so each site has its own: the client adds them in wp-admin like any page, and chooses one of our
templates for their layout when it needs one. Add the page to the menu in the Site Editor.
${react}
## Updates

WordPress and the plugins update from each site's wp-admin, by us or by the client. \`just outdated\` lists the local
site's plugin updates; update locally first when an update is big, and check the shop still works before updating
production.
`,
	};
}
