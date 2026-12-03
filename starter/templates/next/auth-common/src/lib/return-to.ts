/** Only paths on this site, so a crafted sign-in link can't send someone elsewhere afterwards. */
export function safeReturnTo(value: unknown): string {
	return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') ? value : '/';
}
