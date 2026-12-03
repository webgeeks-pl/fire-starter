import type { PortableTextBlock } from 'sanity';
import { sanityClient } from 'sanity:client';

export interface Post {
	title: string;
	slug: string;
	publishedAt: string;
	description?: string;
	body?: PortableTextBlock[];
}

/**
 * Whether the Sanity project is connected yet (see docs/web.md). Until it is, the site builds with no posts instead
 * of failing, so CI and new clones work from the first commit.
 */
export const sanityConfigured = Boolean(import.meta.env.PUBLIC_SANITY_PROJECT_ID);

export async function getPosts(): Promise<Post[]> {
	if (!sanityConfigured) {
		return [];
	}
	return sanityClient.fetch<Post[]>(
		`*[_type == "post" && defined(slug.current)] | order(publishedAt desc) {
			title, "slug": slug.current, publishedAt, description, body
		}`,
	);
}
