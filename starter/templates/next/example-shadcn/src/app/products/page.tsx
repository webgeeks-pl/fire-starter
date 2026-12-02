import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api-client';

// Rendered on every request: the list changes whenever someone saves a product.
export const dynamic = 'force-dynamic';

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export default async function ProductsPage() {
	const products = await api.GET('/api/products').then(
		(result) => result.data ?? [],
		() => undefined,
	);

	return (
		<>
			<div className="flex items-center justify-between">
				<h1 className="text-2xl font-semibold">Products</h1>
				<Button asChild>
					<Link href="/products/new">New product</Link>
				</Button>
			</div>

			{products === undefined ? (
				<p role="alert" className="mt-6 text-destructive">
					Couldn't load products. Is the API running? Try <code>just dev</code>.
				</p>
			) : (
				<ul className="mt-6 divide-y">
					{products.map((product) => (
						<li key={product.id} className="flex justify-between py-2">
							<Link href={`/products/${product.id}`} className="hover:underline">{product.name}</Link>
							<span>{currency.format(Number(product.price))}</span>
						</li>
					))}
					{products.length === 0 && <li className="py-2 text-muted-foreground">No products yet.</li>}
				</ul>
			)}
		</>
	);
}
