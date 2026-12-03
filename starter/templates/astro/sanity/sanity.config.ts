import { defineConfig } from 'sanity';
import { structureTool } from 'sanity/structure';
import { postType } from './src/sanity/schema/post';

// The Studio that editors use at /admin. Content types live in src/sanity/schema/.
export default defineConfig({
	projectId: import.meta.env.PUBLIC_SANITY_PROJECT_ID,
	dataset: import.meta.env.PUBLIC_SANITY_DATASET,
	plugins: [structureTool()],
	schema: { types: [postType] },
});
