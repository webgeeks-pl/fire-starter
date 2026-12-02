import { notFound } from 'next/navigation';
import { api, ApiError } from '@/lib/api-client';
import { ProductForm } from '../product-form';

export default async function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
	const id = Number((await params).id);
	const product = await api.GET('/api/products/{id}', { params: { path: { id } } }).then(
		(result) => result.data,
		(error: unknown) => {
			if (error instanceof ApiError && error.status === 404) {
				notFound();
			}
			throw error;
		},
	);
	return <ProductForm product={product} />;
}
