import { defineField, defineType } from 'sanity';

export const postType = defineType({
	name: 'post',
	title: 'Post',
	type: 'document',
	fields: [
		defineField({ name: 'title', type: 'string', validation: (rule) => rule.required() }),
		defineField({
			name: 'slug',
			type: 'slug',
			options: { source: 'title', maxLength: 96 },
			validation: (rule) => rule.required(),
		}),
		defineField({ name: 'publishedAt', type: 'datetime', validation: (rule) => rule.required() }),
		defineField({ name: 'description', type: 'text', rows: 2 }),
		defineField({ name: 'body', type: 'array', of: [{ type: 'block' }] }),
	],
});
