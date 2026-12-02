import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import type { components } from '<%= contractPackage %>';
import { api } from '../../api-client';
import { validationErrors } from '../../validation-errors';
import './products.css';

type Product = components['schemas']['ProductResponse'];

export function ProductFormPage() {
	const { id } = useParams();
	const productId = id === undefined ? undefined : Number(id);
	const existing = useQuery({
		queryKey: ['products', productId],
		queryFn: async () => (await api.GET('/api/products/{id}', { params: { path: { id: productId! } } })).data,
		enabled: productId !== undefined,
	});

	if (productId !== undefined && existing.isPending) {
		return <p>Loading…</p>;
	}
	// The key starts a fresh form whenever a different product loads.
	return <ProductForm key={productId ?? 'new'} id={productId} product={existing.data} />;
}

function ProductForm({ id, product }: { id?: number; product?: Product }) {
	const navigate = useNavigate();
	const queryClient = useQueryClient();
	const [name, setName] = useState(product?.name ?? '');
	const [price, setPrice] = useState(product ? String(product.price) : '');
	const [errors, setErrors] = useState<Record<string, string[]>>({});

	const done = async () => {
		await queryClient.invalidateQueries({ queryKey: ['products'] });
		await navigate('/products');
	};
	const save = useMutation({
		mutationFn: async (body: { name: string; price: number }) => {
			if (id === undefined) {
				await api.POST('/api/products', { body });
			} else {
				await api.PUT('/api/products/{id}', { params: { path: { id } }, body });
			}
		},
		onSuccess: done,
		onError: (error) => setErrors(validationErrors(error)),
	});
	const remove = useMutation({
		mutationFn: async (productId: number) => {
			await api.DELETE('/api/products/{id}', { params: { path: { id: productId } } });
		},
		onSuccess: done,
	});

	const submit = (event: FormEvent) => {
		event.preventDefault();
		const found: Record<string, string[]> = {};
		if (!name.trim()) {
			found['name'] = ['Enter a name.'];
		}
		if (!(Number(price) > 0)) {
			found['price'] = ['Must be greater than zero.'];
		}
		setErrors(found);
		if (Object.keys(found).length === 0) {
			save.mutate({ name, price: Number(price) });
		}
	};

	return (
		<>
			<h1>{id === undefined ? 'New product' : 'Edit product'}</h1>

			<form className="form" onSubmit={submit} noValidate>
				<label>
					Name
					<input value={name} onChange={(event) => setName(event.target.value)} />
				</label>
				{errors['name']?.map((message) => (
					<p key={message} className="error">
						{message}
					</p>
				))}

				<label>
					Price
					<input
						type="number"
						step="0.01"
						value={price}
						onChange={(event) => setPrice(event.target.value)}
					/>
				</label>
				{errors['price']?.map((message) => (
					<p key={message} className="error">
						{message}
					</p>
				))}

				<div className="actions">
					<button type="submit" className="button" disabled={save.isPending}>
						Save
					</button>
					{id !== undefined && (
						<button type="button" onClick={() => remove.mutate(id)} disabled={remove.isPending}>
							Delete
						</button>
					)}
				</div>
			</form>
		</>
	);
}
