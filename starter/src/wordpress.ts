import type { WordpressFeature, WordpressOptions } from './model.ts';

/** A plugin from wordpress.org, installed by its slug, or one its maker only offers as a download. */
export type WordpressPlugin =
	| { slug: string }
	| {
			/** The folder it unpacks to, which is how WP-CLI knows whether it's installed. */
			folder: string;
			name: string;
			/** Its maker's download page. */
			from: string;
			/** A link that always gives its latest zip, which setup installs from; without one it's downloaded by hand. */
			download?: string;
	  };

export type WordpressFeatureInfo = {
	label: string;
	hint: string;
	/** Needs WooCommerce. */
	shop: boolean;
	plugins: WordpressPlugin[];
};

// Free plugins only, chosen for Polish shops. Paid plugins and themes can be added later, by hand.
export const wordpressFeatures: Record<WordpressFeature, WordpressFeatureInfo> = {
	payments: {
		label: 'Payments',
		hint: 'Przelewy24: BLIK, cards, bank transfers',
		shop: true,
		plugins: [
			{
				folder: 'woo-przelewy24',
				name: 'Przelewy24',
				from: 'https://www.przelewy24.pl/do-pobrania/woocommerce',
				download: 'https://www.przelewy24.pl/do-pobrania/woocommerce-pobierz',
			},
		],
	},
	shipping: {
		label: 'Shipping',
		hint: 'Furgonetka: parcel lockers and couriers',
		shop: true,
		plugins: [{ slug: 'furgonetka' }],
	},
	invoices: {
		label: 'Invoices',
		hint: 'Fakturownia: invoices for orders (needs a paid Fakturownia account)',
		shop: true,
		plugins: [
			{
				folder: 'fakturownia',
				name: 'Fakturownia',
				from: 'https://fakturownia.pl/apps/woocommerce_app',
			},
		],
	},
	omnibus: {
		label: 'Lowest price in 30 days',
		hint: 'required in the EU when showing a discount (Omnibus)',
		shop: true,
		plugins: [{ slug: 'wc-price-history' }],
	},
	cookies: {
		label: 'Cookie consent',
		hint: 'Complianz, with Google Consent Mode',
		shop: false,
		plugins: [{ slug: 'complianz-gdpr' }],
	},
	seo: { label: 'SEO', hint: 'Yoast SEO', shop: false, plugins: [{ slug: 'wordpress-seo' }] },
	forms: {
		label: 'Contact form',
		hint: 'Contact Form 7: messages arrive by email',
		shop: false,
		plugins: [{ slug: 'contact-form-7' }],
	},
	analytics: {
		label: 'Analytics',
		hint: 'Site Kit by Google: Analytics and Search Console',
		shop: false,
		plugins: [{ slug: 'google-site-kit' }],
	},
	english: {
		label: 'English version',
		hint: 'TranslatePress: translate the site, products included, page by page',
		shop: false,
		plugins: [{ slug: 'translatepress-multilingual' }],
	},
};

export const wordpressDefaults: WordpressOptions = {
	shop: true,
	features: ['payments', 'shipping', 'omnibus', 'cookies', 'seo', 'forms', 'analytics'],
	react: false,
	parentTheme: 'twentytwentyfive',
};

export function wordpressFeaturesFor(options: WordpressOptions): WordpressFeature[] {
	return (Object.keys(wordpressFeatures) as WordpressFeature[]).filter(
		(feature) => options.shop || !wordpressFeatures[feature].shop,
	);
}

/** Every plugin the site gets, WooCommerce first: the shop plugins need it active. */
export function wordpressPlugins(options: WordpressOptions): WordpressPlugin[] {
	const chosen = wordpressFeaturesFor(options).filter((feature) =>
		options.features.includes(feature),
	);
	return [
		...(options.shop ? [{ slug: 'woocommerce' }] : []),
		...chosen.flatMap((feature) => wordpressFeatures[feature].plugins),
	];
}

/**
 * Whether wordpress.org has a theme with this slug; undefined when it couldn't be asked (offline), so the question
 * doesn't block anyone.
 */
export async function onWordpressOrg(theme: string): Promise<boolean | undefined> {
	const url = `https://api.wordpress.org/themes/info/1.2/?action=theme_information&request%5Bslug%5D=${encodeURIComponent(theme)}`;
	try {
		const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
		if (response.ok) {
			return true;
		}
		return response.status === 404 ? false : undefined;
	} catch {
		return undefined;
	}
}
