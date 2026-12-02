import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { api } from '../../api-client';
import './products.css';

const currency = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' });

export function ProductsPage() {
	const products = useQuery({
		queryKey: ['products'],
		queryFn: async () => (await api.GET('/api/products')).data ?? [],
	});

	return (
		<>
			<div className="toolbar">
				<h1>Products</h1>
				<Link to="new" className="button">
					New product
				</Link>
			</div>

			{products.isPending ? (
				<p>Loading…</p>
			) : products.isError ? (
				<p role="alert">
					Couldn't load products. Is the API running? Try <code>just dev</code>.
				</p>
			) : (
				<ul className="list">
					{products.data.map((product) => (
						<li key={product.id}>
							<Link to={String(product.id)}>{product.name}</Link>
							<span>{currency.format(Number(product.price))}</span>
						</li>
					))}
					{products.data.length === 0 && <li>No products yet.</li>}
				</ul>
			)}
		</>
	);
}
