import Link from 'next/link';
import { api } from '@/lib/api-client';
import './products.css';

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
			<div className="toolbar">
				<h1>Products</h1>
				<Link href="/products/new" className="button">
					New product
				</Link>
			</div>

			{products === undefined ? (
				<p role="alert">
					Couldn't load products. Is the API running? Try <code>just dev</code>.
				</p>
			) : (
				<ul className="list">
					{products.map((product) => (
						<li key={product.id}>
							<Link href={`/products/${product.id}`}>{product.name}</Link>
							<span>{currency.format(Number(product.price))}</span>
						</li>
					))}
					{products.length === 0 && <li>No products yet.</li>}
				</ul>
			)}
		</>
	);
}
