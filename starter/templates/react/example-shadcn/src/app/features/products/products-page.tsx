import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { api } from '../../api-client';

const currency = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' });

export function ProductsPage() {
	const products = useQuery({
		queryKey: ['products'],
		queryFn: async () => (await api.GET('/api/products')).data ?? [],
	});

	return (
		<>
			<div className="flex items-center justify-between">
				<h1 className="text-2xl font-semibold">Products</h1>
				<Button asChild>
					<Link to="new">New product</Link>
				</Button>
			</div>

			{products.isPending ? (
				<p className="mt-6">Loading…</p>
			) : products.isError ? (
				<p role="alert" className="mt-6 text-destructive">
					Couldn't load products. Is the API running? Try <code>just dev</code>.
				</p>
			) : (
				<ul className="mt-6 divide-y">
					{products.data.map((product) => (
						<li key={product.id} className="flex justify-between py-2">
							<Link to={String(product.id)} className="hover:underline">{product.name}</Link>
							<span>{currency.format(Number(product.price))}</span>
						</li>
					))}
					{products.data.length === 0 && <li className="py-2 text-muted-foreground">No products yet.</li>}
				</ul>
			)}
		</>
	);
}
