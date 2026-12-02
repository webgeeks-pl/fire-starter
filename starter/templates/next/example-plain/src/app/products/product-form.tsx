'use client';

import { useRouter } from 'next/navigation';
import { type FormEvent, useState, useTransition } from 'react';
import type { components } from '<%= contractPackage %>';
import { api } from '@/lib/api-client';
import { validationErrors } from '@/lib/validation-errors';
import './products.css';

type Product = components['schemas']['ProductResponse'];

export function ProductForm({ product }: { product?: Product }) {
	const router = useRouter();
	const [name, setName] = useState(product?.name ?? '');
	const [price, setPrice] = useState(product ? String(product.price) : '');
	const [errors, setErrors] = useState<Record<string, string[]>>({});
	const [pending, startTransition] = useTransition();

	// Back to the list, re-rendered on the server so it shows the change.
	const done = () => {
		router.push('/products');
		router.refresh();
	};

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
		if (Object.keys(found).length > 0) {
			return;
		}
		startTransition(async () => {
			const body = { name, price: Number(price) };
			try {
				if (product) {
					await api.PUT('/api/products/{id}', { params: { path: { id: product.id } }, body });
				} else {
					await api.POST('/api/products', { body });
				}
			} catch (error) {
				setErrors(validationErrors(error));
				return;
			}
			done();
		});
	};

	const remove = (id: number) =>
		startTransition(async () => {
			await api.DELETE('/api/products/{id}', { params: { path: { id } } });
			done();
		});

	return (
		<>
			<h1>{product ? 'Edit product' : 'New product'}</h1>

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
					<button type="submit" className="button" disabled={pending}>
						Save
					</button>
					{product && (
						<button type="button" onClick={() => remove(product.id)} disabled={pending}>
							Delete
						</button>
					)}
				</div>
			</form>
		</>
	);
}
