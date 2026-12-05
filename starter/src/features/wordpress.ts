import type { Context } from '../context.ts';
import { appDir, type WordpressApp } from '../model.ts';
import type { WorkspacePackage } from '../package-manager.ts';
import { argv } from '../package-manager.ts';
import { images, php } from '../versions.ts';
import { wordpressPlugins } from '../wordpress.ts';

export type WordpressPaths = {
	dir: string;
	theme: string;
	plugin: string;
	/** The theme's and plugin's folder name in wp-content, and their text domain. */
	slug: string;
	/** What our global PHP functions and constants start with, as WordPress's coding standards ask. */
	prefix: string;
	/** The plugin's JavaScript, when it has React. */
	pkg: WorkspacePackage;
	url: string;
};

export function wordpressPaths(ctx: Context, app: WordpressApp): WordpressPaths {
	const dir = appDir(app);
	return {
		dir,
		theme: `${dir}/theme`,
		plugin: `${dir}/plugin`,
		slug: ctx.answers.name,
		prefix: ctx.vars['projectSnake']!,
		pkg: { name: `@${ctx.answers.name}/plugin`, dir: `${dir}/plugin` },
		url: `http://localhost:${ctx.ports.get(app.name)}`,
	};
}

export function wordpress(ctx: Context): void {
	const app = ctx.wordpress;
	if (!app) {
		return;
	}
	const { project } = ctx;
	const paths = wordpressPaths(ctx, app);
	const example = ctx.answers.content === 'example';

	project.addFile(`${paths.theme}/style.css`, themeStyle(ctx, app));
	project.addFile(`${paths.theme}/functions.php`, themeFunctions(ctx, paths));
	project.addFile(`${paths.plugin}/${paths.slug}.php`, pluginMain(ctx, app, paths));
	if (example) {
		project.addFile(
			`${paths.plugin}/includes/${app.options.shop ? 'delivery-note' : 'opening-hours'}.php`,
			app.options.shop ? deliveryNote(ctx, paths) : openingHours(ctx, paths),
		);
	}
	if (app.options.react) {
		addReact(ctx, paths, example);
	}

	project.addFile(`${paths.dir}/site.json`, `${JSON.stringify(siteJson(app), null, '\t')}\n`);
	project.addFile(`${paths.dir}/setup.php`, setupScript(ctx, app, paths));
	project.addFile(`${paths.dir}/theme-save.php`, themeSaveScript(ctx, paths));
	project.addFile(`${paths.plugin}/includes/design-for-admins.php`, designForAdmins(ctx, paths));
	project.addFile(
		`${paths.plugin}/includes/security-headers.php`,
		wordpressSecurityHeaders(ctx, paths),
	);
	// Zips of plugins and themes that aren't on wordpress.org; their licences don't let us commit them, and they change.
	project.addFile(`${paths.dir}/downloads/.gitignore`, '*\n!.gitignore\n');

	project.addFile('compose.yaml', compose(paths));
	project.addFile(
		'.env.example',
		[
			'# Filled in by: just secrets-sync',
			'MARIADB_PASSWORD=',
			'MARIADB_ROOT_PASSWORD=',
			'WORDPRESS_DB_PASSWORD=',
			'WP_ADMIN_PASSWORD=',
			'',
		].join('\n'),
	);
	project.mergeJson('composer.json', composerJson(ctx));
	project.addFile('phpcs.xml.dist', phpcsRuleset(ctx, paths));
	project.addLines('.gitignore', [
		'',
		'# WordPress',
		'/vendor/',
		`${paths.plugin}/build/`,
		// A copy of a live database, for debugging; it holds customers' data.
		'*.sql',
	]);

	const tools = 'docker compose run --rm tools';
	project.addCheck('lint', `${tools} vendor/bin/phpcs`);
	// phpcbf exits non-zero whenever it changed something, which isn't a failure here.
	project.addCheck('fmt', `-${tools} vendor/bin/phpcbf`);
	project.addCheck(
		'build',
		`${tools} sh -c "find ${paths.dir} -name '*.php' -not -path '*/node_modules/*' -not -path '*/build/*' -print0 | xargs -0 -n1 php -l > /dev/null"`,
	);
	if (app.options.react) {
		project.addCheck('build', ctx.pm.run(paths.pkg, 'build'));
	}
	project.addCommand({
		label: 'Installing the PHP checking tools',
		...argv(`${tools} composer install --no-interaction --no-progress`),
		// Needs Docker running; `just install` does it again later.
		optional: true,
	});

	project.addRecipe({
		group: 'wordpress',
		name: 'wp-setup',
		doc: `Install WordPress and the plugins in ${paths.dir}/site.json locally; safe to run again`,
		// It needs the site running, and stops it afterwards, also when it fails: just dev starts it for working on.
		lines: [
			'docker compose up -d --wait && docker compose run --rm cli wp eval-file /site/setup.php --skip-wordpress; status=$?; docker compose stop; exit $status',
		],
		windowsLines: [
			'docker compose up -d --wait; if ($LASTEXITCODE -eq 0) { docker compose run --rm cli wp eval-file /site/setup.php --skip-wordpress }; $status = $LASTEXITCODE; docker compose stop; exit $status',
		],
	});
	project.addRecipe({
		group: 'wordpress',
		name: 'wp',
		params: '+args',
		doc: 'Any WP-CLI command on the local site, e.g. just wp plugin list',
		lines: ['docker compose run --rm cli wp "$@"'],
		windowsLines: ['docker compose run --rm cli wp @args', 'exit $LASTEXITCODE'],
		windowsScript: true,
	});
	project.addRecipe({
		group: 'wordpress',
		name: 'wp-reset',
		doc: 'Delete the local site (database, uploads, plugins) and set it up again',
		confirm: 'Delete the local WordPress site and everything in it? [y/N]',
		lines: ['docker compose down --volumes', 'just wp-setup'],
	});
	project.addRecipe({
		group: 'wordpress',
		name: 'theme-save',
		doc: `Move what you changed in the local Site Editor into ${paths.theme}/, to commit`,
		lines: [
			'docker compose run --rm cli wp eval-file /site/theme-save.php --user=admin',
			'git status --short ' + paths.theme,
		],
	});
}

function themeStyle(ctx: Context, app: WordpressApp): string {
	return `/*
Theme Name: ${ctx.vars['projectPascal']}
Template: ${app.options.parentTheme}
Description: How ${ctx.answers.name} looks, built on ${app.options.parentTheme}. To change one of its templates, copy it here and edit the copy.
Version: 0.1.0
Requires at least: ${php.wordpress}
Requires PHP: ${php.minimum}
Text Domain: ${ctx.answers.name}
*/
`;
}

function fileComment(ctx: Context, what: string): string {
	return `<?php
/**
 * ${what}
 *
 * @package ${ctx.vars['projectPascal']}
 */
`;
}

function themeFunctions(ctx: Context, paths: WordpressPaths): string {
	return `${fileComment(ctx, `${ctx.vars['projectPascal']} theme. Only how the site looks goes here; features go in the plugin, so they survive a change of theme.`)}
defined( 'ABSPATH' ) || exit;

add_action( 'wp_enqueue_scripts', '${paths.prefix}_styles' );

/**
 * Loads this theme's style.css after the parent theme's styles: WordPress loads a child theme's own only when asked.
 */
function ${paths.prefix}_styles(): void {
	wp_enqueue_style( '${paths.slug}', get_stylesheet_uri(), array(), wp_get_theme()->get( 'Version' ) );
}
`;
}

function wordpressSecurityHeaders(ctx: Context, paths: WordpressPaths): string {
	return `<?php
/**
 * Security headers on the pages visitors see. WordPress sends none of these itself.
 *
 * @package ${ctx.vars['projectPascal']}
 */

defined( 'ABSPATH' ) || exit;

add_action( 'send_headers', '${paths.prefix}_security_headers' );

/**
 * Only the ones no plugin can trip over. A policy listing what scripts may run would break plugins, which add
 * inline scripts and outside services all the time.
 */
function ${paths.prefix}_security_headers(): void {
	header( 'X-Content-Type-Options: nosniff' );
	header( 'Referrer-Policy: strict-origin-when-cross-origin' );
	header( 'X-Frame-Options: SAMEORIGIN' );
	header( "Content-Security-Policy: object-src 'none'; base-uri 'self'; frame-ancestors 'self'" );
	if ( is_ssl() ) {
		header( 'Strict-Transport-Security: max-age=31536000' );
	}
}
`;
}

function pluginMain(ctx: Context, app: WordpressApp, paths: WordpressPaths): string {
	const example = ctx.answers.content === 'example';
	const includes = [
		`require_once __DIR__ . '/includes/design-for-admins.php';`,
		`require_once __DIR__ . '/includes/security-headers.php';`,
		...(example
			? [
					`require_once __DIR__ . '/includes/${app.options.shop ? 'delivery-note' : 'opening-hours'}.php';`,
				]
			: []),
	];
	const blocks = app.options.react
		? `
add_action( 'init', '${paths.prefix}_register_blocks' );

/**
 * Registers every block in build/, which \`just build\` (or \`just dev\`) makes from src/.
 */
function ${paths.prefix}_register_blocks(): void {
	foreach ( (array) glob( __DIR__ . '/build/*/block.json' ) as $block ) {
		register_block_type( dirname( $block ) );
	}
}
`
		: '';
	return `<?php
/**
 * Plugin Name: ${ctx.vars['projectPascal']}
 * Description: What ${ctx.answers.name} does that WordPress${app.options.shop ? ', WooCommerce' : ''} and other plugins don't. Features go here rather than in the theme, so they survive a change of theme.
 * Version: 0.1.0
 * Requires at least: ${php.wordpress}
 * Requires PHP: ${php.minimum}${app.options.shop ? '\n * Requires Plugins: woocommerce' : ''}
 * Text Domain: ${paths.slug}
 *
 * @package ${ctx.vars['projectPascal']}
 */

defined( 'ABSPATH' ) || exit;
${includes.length > 0 ? `\n${includes.join('\n')}\n` : ''}${blocks}`;
}

function deliveryNote(ctx: Context, paths: WordpressPaths): string {
	return `${fileComment(ctx, 'An example of changing a WooCommerce page from the plugin: a note under the Add to cart button. Change it or delete it.')}
defined( 'ABSPATH' ) || exit;

add_action( 'woocommerce_single_product_summary', '${paths.prefix}_delivery_note', 35 );

/**
 * Prints the delivery note.
 */
function ${paths.prefix}_delivery_note(): void {
	echo '<p class="${paths.slug}-delivery-note">' . esc_html__( 'Ships within 3 working days.', '${paths.slug}' ) . '</p>';
}
`;
}

function openingHours(ctx: Context, paths: WordpressPaths): string {
	return `${fileComment(ctx, 'An example of a feature in the plugin: the [opening_hours] shortcode, for any page. Change it or delete it.')}
defined( 'ABSPATH' ) || exit;

add_shortcode( 'opening_hours', '${paths.prefix}_opening_hours' );

/**
 * Returns the opening hours as a list; a shortcode returns its HTML rather than printing it.
 */
function ${paths.prefix}_opening_hours(): string {
	$hours = array(
		__( 'Monday to Friday: 9:00 to 17:00', '${paths.slug}' ),
		__( 'Saturday: 10:00 to 14:00', '${paths.slug}' ),
	);
	return '<ul class="${paths.slug}-opening-hours"><li>' . implode( '</li><li>', array_map( 'esc_html', $hours ) ) . '</li></ul>';
}
`;
}

function addReact(ctx: Context, paths: WordpressPaths, example: boolean): void {
	const { project } = ctx;
	const block = example ? 'price-calculator' : 'widget';
	const dir = `${paths.plugin}/src/${block}`;
	project.mergeJson(`${paths.plugin}/package.json`, {
		name: paths.pkg.name,
		private: true,
		scripts: {
			// --webpack-copy-php: blocks' render.php files go to build/ with the rest.
			build: 'wp-scripts build --webpack-copy-php',
			start: 'wp-scripts start --webpack-copy-php',
		},
		// WordPress provides React and its @wordpress packages on the page, so the build leaves them out.
		devDependencies: { '@wordpress/scripts': php.wordpressScripts },
	});
	project.mergeJson(`${dir}/block.json`, {
		$schema: 'https://schemas.wp.org/trunk/block.json',
		apiVersion: 3,
		name: `${paths.slug}/${block}`,
		title: example ? 'Price calculator' : 'Widget',
		category: 'widgets',
		description: example
			? 'Estimates a price from a width and a height. An example of React in the plugin: change it or delete it.'
			: 'A React component on the page.',
		...(example
			? { attributes: { pricePerSquareMetre: { type: 'number', default: 200 } } }
			: {}),
		supports: { html: false },
		textdomain: paths.slug,
		editorScript: 'file:./index.js',
		viewScript: 'file:./view.js',
		render: 'file:./render.php',
	});
	const component = example ? 'Calculator' : 'Widget';
	project.addFile(
		`${dir}/index.js`,
		example
			? `import { InspectorControls, useBlockProps } from '@wordpress/block-editor';
import { registerBlockType } from '@wordpress/blocks';
import { PanelBody, TextControl } from '@wordpress/components';
import { __ } from '@wordpress/i18n';
import metadata from './block.json';
import { Calculator } from './calculator';

registerBlockType(metadata.name, {
	edit({ attributes, setAttributes }) {
		return (
			<>
				<InspectorControls>
					<PanelBody title={__('Price', '${paths.slug}')}>
						<TextControl
							__next40pxDefaultSize
							__nextHasNoMarginBottom
							label={__('Price per square metre', '${paths.slug}')}
							type="number"
							value={attributes.pricePerSquareMetre}
							onChange={(value) => setAttributes({ pricePerSquareMetre: Number(value) })}
						/>
					</PanelBody>
				</InspectorControls>
				<div {...useBlockProps()}>
					<Calculator pricePerSquareMetre={attributes.pricePerSquareMetre} />
				</div>
			</>
		);
	},
});
`
			: `import { useBlockProps } from '@wordpress/block-editor';
import { registerBlockType } from '@wordpress/blocks';
import metadata from './block.json';
import { Widget } from './widget';

registerBlockType(metadata.name, {
	edit() {
		return (
			<div {...useBlockProps()}>
				<Widget />
			</div>
		);
	},
});
`,
	);
	project.addFile(
		`${dir}/${example ? 'calculator' : 'widget'}.js`,
		example
			? `import { useState } from '@wordpress/element';
import { __, sprintf } from '@wordpress/i18n';

export function Calculator({ pricePerSquareMetre }) {
	const [width, setWidth] = useState(30);
	const [height, setHeight] = useState(40);
	const price = ((width * height) / 10000) * pricePerSquareMetre;
	return (
		<div className="${paths.slug}-calculator">
			<label>
				{__('Width (cm)', '${paths.slug}')}
				<input
					type="number"
					min="1"
					value={width}
					onChange={(event) => setWidth(Number(event.target.value))}
				/>
			</label>
			<label>
				{__('Height (cm)', '${paths.slug}')}
				<input
					type="number"
					min="1"
					value={height}
					onChange={(event) => setHeight(Number(event.target.value))}
				/>
			</label>
			<p>{sprintf(__('Price: %s', '${paths.slug}'), price.toFixed(2))}</p>
		</div>
	);
}
`
			: `import { __ } from '@wordpress/i18n';

export function Widget() {
	return <p>{__('Hello from React.', '${paths.slug}')}</p>;
}
`,
	);
	project.addFile(
		`${dir}/view.js`,
		`import { createRoot } from '@wordpress/element';
import { ${component} } from './${example ? 'calculator' : 'widget'}';

// render.php leaves an empty element with the block's settings, and React takes it over in the browser.
for (const element of document.querySelectorAll('.wp-block-${paths.slug}-${block}')) {
	createRoot(element).render(${example ? `<${component} pricePerSquareMetre={Number(element.dataset.pricePerSquareMetre)} />` : `<${component} />`});
}
`,
	);
	project.addFile(
		`${dir}/render.php`,
		`${fileComment(ctx, `The ${example ? 'price calculator' : 'widget'}'s markup: an empty element that view.js fills in the browser.`)}
?>
<div <?php echo get_block_wrapper_attributes(${example ? ` array( 'data-price-per-square-metre' => (string) $attributes['pricePerSquareMetre'] ) ` : ''}); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- it escapes what it builds. ?>></div>
`,
	);
}

function designForAdmins(ctx: Context, paths: WordpressPaths): string {
	return `${fileComment(ctx, 'Only administrators change templates, template parts and global styles. Those live in our theme, and a site where someone edits one keeps showing that edit instead of what we deploy. Shop managers still edit menus, pages and products.')}
defined( 'ABSPATH' ) || exit;

add_filter( 'register_post_type_args', '${paths.prefix}_design_for_admins', 10, 2 );
add_filter( 'rest_request_before_callbacks', '${paths.prefix}_design_for_admins_rest', 10, 3 );

/**
 * Asks for manage_options instead of edit_theme_options, which shop managers have, to change the site's design.
 *
 * @param array  $args      How the post type is registered.
 * @param string $post_type Its name.
 */
function ${paths.prefix}_design_for_admins( array $args, string $post_type ): array {
	if ( ! in_array( $post_type, array( 'wp_template', 'wp_template_part', 'wp_global_styles' ), true ) ) {
		return $args;
	}
	foreach ( $args['capabilities'] ?? array() as $action => $capability ) {
		// Reading stays open: the Site Editor shows templates while editing menus.
		if ( 'edit_theme_options' === $capability && ! in_array( $action, array( 'read', 'read_private_posts' ), true ) ) {
			$args['capabilities'][ $action ] = 'manage_options';
		}
	}
	return $args;
}

/**
 * The Site Editor saves templates through these routes, which check edit_theme_options themselves.
 *
 * @param mixed           $response What the request returns so far.
 * @param array           $handler  The route's handler.
 * @param WP_REST_Request $request  The request.
 * @return mixed
 */
function ${paths.prefix}_design_for_admins_rest( $response, array $handler, WP_REST_Request $request ) {
	$changes = 'GET' !== $request->get_method() && 'HEAD' !== $request->get_method();
	if ( $changes && preg_match( '#^/wp/v2/(templates|template-parts|global-styles)(/|$)#', $request->get_route() ) && ! current_user_can( 'manage_options' ) ) {
		return new WP_Error( 'rest_forbidden', __( 'Only administrators can change the site design.', '${paths.slug}' ), array( 'status' => 403 ) );
	}
	return $response;
}
`;
}

function themeSaveScript(ctx: Context, paths: WordpressPaths): string {
	return `<?php
/**
 * Moves what was changed in the local Site Editor into our theme, and out of the database: \`just theme-save\`
 * runs it with \`wp eval-file\`. Files in the theme reach every site with a deploy; the database never leaves this machine.
 *
 * Only templates someone edited or made are copied. Create Block Theme alone would also copy the ones WooCommerce
 * brings, and copies stop getting WooCommerce's fixes.
 *
 * @package ${ctx.vars['projectPascal']}
 */

$${paths.prefix}_theme = get_stylesheet_directory();
if ( get_stylesheet() !== '${paths.slug}' ) {
	WP_CLI::error( "The active theme isn't ${paths.slug}. Run: just wp-setup" );
}

// Colours, fonts, spacing: Create Block Theme writes only what differs from the parent into our theme.json, and copies
// fonts added in the Site Editor into the theme.
$${paths.prefix}_request = new WP_REST_Request( 'POST', '/create-block-theme/v1/save' );
$${paths.prefix}_request->set_body_params(
	array(
		'saveStyle'     => true,
		'saveFonts'     => true,
		'saveTemplates' => false,
		'savePatterns'  => false,
	)
);
$${paths.prefix}_response = rest_do_request( $${paths.prefix}_request );
if ( $${paths.prefix}_response->is_error() ) {
	WP_CLI::error( "Create Block Theme couldn't save the styles (run just wp-setup if it's missing): " . wp_json_encode( $${paths.prefix}_response->get_data() ) );
}

$${paths.prefix}_json_file = $${paths.prefix}_theme . '/theme.json';
$${paths.prefix}_json      = file_exists( $${paths.prefix}_json_file )
	? json_decode( file_get_contents( $${paths.prefix}_json_file ), true )
	: array(
		'$schema' => 'https://schemas.wp.org/trunk/theme.json',
		'version' => 3,
	);
$${paths.prefix}_saved     = array();

foreach ( array( 'wp_template' => 'templates', 'wp_template_part' => 'parts' ) as $${paths.prefix}_type => $${paths.prefix}_folder ) {
	foreach ( get_block_templates( array(), $${paths.prefix}_type ) as $${paths.prefix}_template ) {
		if ( 'custom' !== $${paths.prefix}_template->source ) {
			continue;
		}
		// A menu by its database ID would be another menu, or none, on other sites. Without one, the block shows the
		// site's own menu.
		$${paths.prefix}_content = preg_replace( '/,?"ref":\\d+/', '', $${paths.prefix}_template->content );
		$${paths.prefix}_content = str_replace( '{,', '{', $${paths.prefix}_content );
		$${paths.prefix}_file    = "$${paths.prefix}_folder/{$${paths.prefix}_template->slug}.html";
		wp_mkdir_p( "$${paths.prefix}_theme/$${paths.prefix}_folder" );
		file_put_contents( "$${paths.prefix}_theme/$${paths.prefix}_file", $${paths.prefix}_content . "\n" );

		// New ones exist only once theme.json names them.
		if ( 'wp_template' === $${paths.prefix}_type && $${paths.prefix}_template->is_custom ) {
			$${paths.prefix}_json['customTemplates'] = array_values(
				array_filter( $${paths.prefix}_json['customTemplates'] ?? array(), fn( $t ) => $t['name'] !== $${paths.prefix}_template->slug )
			);
			$${paths.prefix}_json['customTemplates'][] = array(
				'name'      => $${paths.prefix}_template->slug,
				'title'     => $${paths.prefix}_template->title,
				'postTypes' => array( 'page' ),
			);
		}
		if ( 'wp_template_part' === $${paths.prefix}_type && ! file_exists( get_template_directory() . "/parts/{$${paths.prefix}_template->slug}.html" ) ) {
			$${paths.prefix}_json['templateParts'] = array_values(
				array_filter( $${paths.prefix}_json['templateParts'] ?? array(), fn( $t ) => $t['name'] !== $${paths.prefix}_template->slug )
			);
			$${paths.prefix}_json['templateParts'][] = array(
				'name'  => $${paths.prefix}_template->slug,
				'title' => $${paths.prefix}_template->title,
				'area'  => $${paths.prefix}_template->area,
			);
		}

		if ( str_contains( $${paths.prefix}_content, '/wp-content/uploads/' ) ) {
			WP_CLI::warning( "$${paths.prefix}_file shows an image from this site's media library, which other sites don't have. Put the image in ${paths.theme}/assets/ and use it from a pattern instead (docs/wordpress.md)." );
		}
		wp_delete_post( $${paths.prefix}_template->wp_id, true );
		$${paths.prefix}_saved[] = $${paths.prefix}_file;
	}
}

if ( isset( $${paths.prefix}_json['customTemplates'] ) || isset( $${paths.prefix}_json['templateParts'] ) ) {
	file_put_contents( $${paths.prefix}_json_file, wp_json_encode( $${paths.prefix}_json, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE ) . "\n" );
}
wp_get_theme()->cache_delete();

WP_CLI::success(
	$${paths.prefix}_saved
		? 'Saved: theme.json and ' . implode( ', ', $${paths.prefix}_saved ) . '. Check the site still looks right, then commit them.'
		: 'Saved the styles into theme.json; no templates were changed. Check the site still looks right, then commit.'
);
`;
}

function siteJson(app: WordpressApp): Record<string, unknown> {
	const plugins = wordpressPlugins(app.options);
	return {
		language: 'pl_PL',
		theme: app.options.parentTheme,
		...(app.options.parentThemeFrom ? { themeFrom: app.options.parentThemeFrom } : {}),
		plugins: plugins.flatMap((plugin) => ('slug' in plugin ? [plugin.slug] : [])),
		manual: plugins.flatMap((plugin) => ('slug' in plugin ? [] : [plugin])),
		// Only on our machines: just theme-save uses it to write Site Editor changes into the theme.
		local: ['create-block-theme'],
	};
}

function setupScript(ctx: Context, app: WordpressApp, paths: WordpressPaths): string {
	const shop = app.options.shop;
	const exampleProduct = shop && ctx.answers.content === 'example';
	return `<?php
/**
 * Sets up the local site: \`just wp-setup\` runs it in the cli container with \`wp eval-file\`.
 *
 * Safe to run again: it only adds what's missing. Staging and production are set up in their wp-admin instead
 * (docs/wordpress.md), because there the client manages plugins too.
 *
 * @package ${ctx.vars['projectPascal']}
 */

$site = json_decode( file_get_contents( __DIR__ . '/site.json' ), true );

/**
 * Runs a WP-CLI command in a new process, so each one sees what the previous ones changed.
 *
 * @param string $command The command, without "wp".
 * @param bool   $check   Stop the setup if the command fails.
 */
function ${paths.prefix}_wp( string $command, bool $check = true ): bool {
	$result = WP_CLI::runcommand(
		$command,
		array(
			'return'     => 'all',
			'exit_error' => false,
		)
	);
	if ( 0 !== $result->return_code && $check ) {
		WP_CLI::error( "wp $command failed:\\n" . $result->stderr );
	}
	return 0 === $result->return_code;
}

if ( ! getenv( 'WP_ADMIN_PASSWORD' ) ) {
	WP_CLI::error( 'WP_ADMIN_PASSWORD is missing from .env. Get it with: just secrets-sync' );
}

if ( ! ${paths.prefix}_wp( 'core is-installed', false ) ) {
	WP_CLI::log( 'Installing WordPress…' );
	${paths.prefix}_wp(
		sprintf(
			'core install --url=${paths.url} --title=%s --admin_user=admin --admin_password=%s --admin_email=admin@example.com --skip-email',
			escapeshellarg( '${ctx.vars['projectPascal']}' ),
			escapeshellarg( getenv( 'WP_ADMIN_PASSWORD' ) )
		)
	);
	${paths.prefix}_wp( 'language core install ' . $site['language'] . ' --activate' );
	${paths.prefix}_wp( 'option update timezone_string Europe/Warsaw' );
	${paths.prefix}_wp( "rewrite structure '/%postname%/'" );
}

// Zips downloaded by hand, by the folder each unpacks to.
$${paths.prefix}_zips = array();
foreach ( (array) glob( __DIR__ . '/downloads/*.zip' ) as $zip ) {
	$archive = new ZipArchive();
	if ( true !== $archive->open( $zip ) ) {
		WP_CLI::warning( basename( $zip ) . " isn't a zip file." );
		continue;
	}
	$${paths.prefix}_zips[ strtok( $archive->getNameIndex( 0 ), '/' ) ] = $zip;
	$archive->close();
}

WP_CLI::log( 'Theme…' );
if ( ! ${paths.prefix}_wp( 'theme is-installed ' . $site['theme'], false ) ) {
	if ( isset( $${paths.prefix}_zips[ $site['theme'] ] ) ) {
		${paths.prefix}_wp( 'theme install ' . escapeshellarg( $${paths.prefix}_zips[ $site['theme'] ] ) );
	} elseif ( ! empty( $site['themeFrom'] ) ) {
		WP_CLI::error( "Our theme is built on {$site['theme']}, which isn't installed: download its zip from {$site['themeFrom']} into ${paths.dir}/downloads/ and run just wp-setup again." );
	} else {
		${paths.prefix}_wp( 'theme install ' . $site['theme'] );
	}
}
${paths.prefix}_wp( 'theme activate ${paths.slug}' );

WP_CLI::log( 'Plugins…' );
// In one command: it skips what's installed and activates in order, WooCommerce before the plugins that need it.
// On a fresh site, plugins activated by separate commands here ended up inactive.
$${paths.prefix}_plugins = array_merge( $site['plugins'], $site['local'] );
if ( $${paths.prefix}_plugins ) {
	${paths.prefix}_wp( 'plugin install ' . implode( ' ', $${paths.prefix}_plugins ) . ' --activate' );
}

// Plugins from their makers' sites: any other zip in downloads/ that isn't installed yet.
foreach ( $${paths.prefix}_zips as $folder => $zip ) {
	if ( $folder !== $site['theme'] && ! ${paths.prefix}_wp( "plugin is-installed $folder", false ) ) {
		${paths.prefix}_wp( 'plugin install ' . escapeshellarg( $zip ) . ' --activate' );
	}
}
foreach ( $site['manual'] as $plugin ) {
	if ( ${paths.prefix}_wp( 'plugin is-installed ' . $plugin['folder'], false ) ) {
		continue;
	}
	if ( ! empty( $plugin['download'] ) ) {
		${paths.prefix}_wp( 'plugin install ' . escapeshellarg( $plugin['download'] ) . ' --activate', false );
	}
	if ( ! ${paths.prefix}_wp( 'plugin is-installed ' . $plugin['folder'], false ) ) {
		WP_CLI::warning( "{$plugin['name']} isn't installed: download its zip from {$plugin['from']} into ${paths.dir}/downloads/ and run just wp-setup again." );
	}
}

${paths.prefix}_wp( 'plugin activate ${paths.slug}' );
${paths.prefix}_wp( 'language plugin install --all ' . $site['language'], false );
${paths.prefix}_wp( 'language theme install --all ' . $site['language'], false );
${
	shop
		? `
// Once per site, and only once it got this far, so a run that stopped halfway still sets them next time.
if ( ! ${paths.prefix}_wp( 'option get ${paths.prefix}_local_setup', false ) ) {
	WP_CLI::log( 'WooCommerce: Polish defaults…' );
	${paths.prefix}_wp( 'option update woocommerce_default_country PL' );
	${paths.prefix}_wp( 'option update woocommerce_currency PLN' );
	${paths.prefix}_wp( 'option update woocommerce_coming_soon no' );
	${paths.prefix}_wp( 'option update woocommerce_onboarding_profile \\'{"skipped":true}\\' --format=json' );
	${paths.prefix}_wp( 'wc tool run install_pages --user=admin', false );${
		exampleProduct
			? `
	${paths.prefix}_wp( 'wc product create --user=admin --name=' . escapeshellarg( 'Example product' ) . ' --regular_price=99 --status=publish' );`
			: ''
	}
	${paths.prefix}_wp( 'option update ${paths.prefix}_local_setup 1' );
}
`
		: ''
}
WP_CLI::success( 'Set up. just dev runs it at ${paths.url} (wp-admin: admin, password: WP_ADMIN_PASSWORD in .env).' );
`;
}

function compose(paths: WordpressPaths): string {
	const port = new URL(paths.url).port;
	const envFile = `    env_file:
      - path: .env
        required: false`;
	const wordpressEnv = `      WORDPRESS_DB_HOST: db
      WORDPRESS_DB_USER: wordpress
      WORDPRESS_DB_NAME: wordpress`;
	const ours = `      - ./${paths.theme}:/var/www/html/wp-content/themes/${paths.slug}
      - ./${paths.plugin}:/var/www/html/wp-content/plugins/${paths.slug}`;
	return `# The local site. \`just dev\` starts it; \`just wp-setup\` installs WordPress and the plugins into it.
# Passwords come from .env (just secrets-sync); without one, \`just check\` can still run the PHP tools.
name: ${paths.slug}

services:
  db:
    image: ${images.mariadb}
${envFile}
    environment:
      MARIADB_DATABASE: wordpress
      MARIADB_USER: wordpress
    volumes:
      - db:/var/lib/mysql
    healthcheck:
      test: ['CMD', 'healthcheck.sh', '--connect', '--innodb_initialized']
      interval: 5s
      timeout: 5s
      retries: 30

  wordpress:
    image: ${images.wordpress}
    ports:
      - '${port}:80'
${envFile}
    environment:
${wordpressEnv}
      WORDPRESS_DEBUG: '1'
      # Apache as you, not www-data, so what WordPress writes into the theme (just theme-save) is yours to commit.
      APACHE_RUN_USER: '#\${WP_UID:-1000}'
      APACHE_RUN_GROUP: '#\${WP_GID:-1000}'
    # Apache looks up that user's name, and the image has no user with your ID: without one it warns at every start.
    entrypoint:
      - sh
      - -c
      - |
        grep -q '^[^:]*:[^:]*:\${WP_UID:-1000}:' /etc/passwd || echo 'site:x:\${WP_UID:-1000}:\${WP_GID:-1000}::/var/www:/usr/sbin/nologin' >> /etc/passwd
        grep -q '^[^:]*:[^:]*:\${WP_GID:-1000}:' /etc/group || echo 'site:x:\${WP_GID:-1000}:' >> /etc/group
        exec docker-entrypoint.sh "$$@"
      - docker-entrypoint.sh
    command: [apache2-foreground]
    configs:
      - source: php
        target: /usr/local/etc/php/conf.d/zz-local.ini
    volumes:
      # WordPress itself, plugins and uploads: kept between restarts, never in git.
      - wordpress:/var/www/html
${ours}
    depends_on:
      db:
        condition: service_healthy
    healthcheck:
      # Ready once the image has copied WordPress into its volume. Not a web request: those would fill just dev's log.
      test: ['CMD', 'test', '-f', '/var/www/html/wp-includes/version.php']
      interval: 5s
      timeout: 5s
      retries: 30

  # WP-CLI, for just wp and just wp-setup.
  cli:
    image: ${images.wordpressCli}
    profiles: [tools]
    # The same user as Apache, so both can change the same files.
    user: '\${WP_UID:-1000}:\${WP_GID:-1000}'
${envFile}
    environment:
${wordpressEnv}
      WP_CLI_CACHE_DIR: /tmp/wp-cli-cache
    configs:
      - source: php
        target: /usr/local/etc/php/conf.d/zz-local.ini
    volumes:
      - wordpress:/var/www/html
${ours}
      - ./${paths.dir}:/site:ro
    depends_on:
      db:
        condition: service_healthy

  # PHP's checking tools (just lint, just fmt), so nobody needs PHP or Composer installed.
  tools:
    image: ${images.composer}
    profiles: [tools]
    working_dir: /app
    # As you, so composer.lock and what phpcbf fixes stay yours.
    user: '\${WP_UID:-1000}:\${WP_GID:-1000}'
    environment:
      COMPOSER_HOME: /tmp/composer
    volumes:
      - .:/app

configs:
  # PHP's default 128 MB isn't enough for WooCommerce and its plugins together; uploads of product photos need more
  # than 2 MB.
  php:
    content: |
      memory_limit = 512M
      upload_max_filesize = 64M
      post_max_size = 64M

volumes:
  db:
  wordpress:
`;
}

function composerJson(ctx: Context): Record<string, unknown> {
	return {
		name: `${ctx.answers.name}/${ctx.answers.name}`,
		description:
			"Tools that check our PHP. WordPress and its plugins aren't Composer packages here: see docs/wordpress.md.",
		type: 'project',
		license: 'proprietary',
		'require-dev': {
			'wp-coding-standards/wpcs': php.wpcs,
			'phpcompatibility/phpcompatibility-wp': php.phpcompatibilityWp,
			'dealerdirect/phpcodesniffer-composer-installer': php.phpcsInstaller,
		},
		config: {
			'allow-plugins': { 'dealerdirect/phpcodesniffer-composer-installer': true },
		},
	};
}

function phpcsRuleset(ctx: Context, paths: WordpressPaths): string {
	return `<?xml version="1.0"?>
<ruleset name="${ctx.answers.name}">
	<description>WordPress's coding standards for our theme and plugin.</description>

	<file>${paths.theme}</file>
	<file>${paths.plugin}</file>
	<exclude-pattern>*/build/*</exclude-pattern>
	<exclude-pattern>*/node_modules/*</exclude-pattern>

	<arg name="extensions" value="php"/>
	<arg name="colors"/>
	<arg value="sp"/>

	<!-- The oldest PHP and WordPress the site must run on: the hosting's. -->
	<config name="testVersion" value="${php.minimum}-"/>
	<config name="minimum_wp_version" value="${php.wordpress}"/>

	<rule ref="WordPress"/>
	<rule ref="PHPCompatibilityWP"/>

	<rule ref="WordPress.WP.I18n">
		<properties>
			<property name="text_domain" type="array">
				<element value="${paths.slug}"/>
			</property>
		</properties>
	</rule>
	<rule ref="WordPress.NamingConventions.PrefixAllGlobals">
		<properties>
			<property name="prefixes" type="array">
				<element value="${paths.prefix}"/>
			</property>
		</properties>
	</rule>
</ruleset>
`;
}
