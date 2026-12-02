import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Joins class names, letting later Tailwind classes override earlier ones (e.g. a caller's padding). */
export function cn(...inputs: ClassValue[]) {
	return twMerge(clsx(inputs));
}
