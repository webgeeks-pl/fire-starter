const formatter = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' });

/** Dates on the site read the same everywhere, whatever the build machine's time zone. */
export function formatDate(date: Date): string {
	return formatter.format(date);
}
