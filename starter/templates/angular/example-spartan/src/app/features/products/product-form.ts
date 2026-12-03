import { Component, inject, input, linkedSignal, numberAttribute } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { form, FormField, maxLength, min, required, submit } from '@angular/forms/signals';
import { Router } from '@angular/router';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmFieldImports } from '@spartan-ng/helm/field';
import { HlmInput } from '@spartan-ng/helm/input';
import { firstValueFrom, of } from 'rxjs';
import { ApiClient } from '../../core/api-client';
import { serverErrors } from '../../core/server-errors';

@Component({
	selector: 'app-product-form',
	imports: [FormField, HlmButton, HlmFieldImports, HlmInput],
	template: `
		<h1 class="text-2xl font-semibold">{{ id() ? 'Edit product' : 'New product' }}</h1>

		<form class="mt-6 grid max-w-sm gap-4" (submit)="save($event)" novalidate>
			<hlm-field>
				<label hlmFieldLabel for="name">Name</label>
				<input hlmInput id="name" [formField]="productForm.name" />
				@for (error of productForm.name().errors(); track error) {
					<hlm-field-error>{{ error.message ?? 'Required' }}</hlm-field-error>
				}
			</hlm-field>

			<hlm-field>
				<label hlmFieldLabel for="price">Price</label>
				<input hlmInput id="price" type="number" step="0.01" [formField]="productForm.price" />
				@for (error of productForm.price().errors(); track error) {
					<hlm-field-error>{{ error.message ?? 'Must be greater than zero' }}</hlm-field-error>
				}
			</hlm-field>

			<div class="flex gap-2">
				<button hlmBtn type="submit" [disabled]="productForm().submitting()">Save</button>
				@if (id()) {
					<button hlmBtn variant="destructive" type="button" (click)="delete()">Delete</button>
				}
			</div>
		</form>
	`,
})
export class ProductForm {
	private readonly api = inject(ApiClient);
	private readonly router = inject(Router);

	/** Bound from the route parameter; missing on /products/new. */
	readonly id = input(undefined, { transform: numberAttribute });

	private readonly existing = rxResource({
		params: () => this.id(),
		stream: ({ params: id }) =>
			Number.isNaN(id) ? of(undefined) : this.api.get('/api/products/{id}', { path: { id } }),
	});

	// Follows the loaded product, but stays editable.
	private readonly model = linkedSignal(() => {
		const product = this.existing.value();
		return { name: product?.name ?? '', price: product?.price ?? 0 };
	});

	protected readonly productForm = form(this.model, (path) => {
		required(path.name, { message: 'Enter a name.' });
		maxLength(path.name, 100);
		min(path.price, 0.01, { message: 'Must be greater than zero.' });
	});

	protected async save(event: Event): Promise<void> {
		event.preventDefault();
		await submit(this.productForm, async (fields) => {
			const body = fields().value();
			const id = this.id();
			try {
				if (id && !Number.isNaN(id)) {
					await firstValueFrom(this.api.put('/api/products/{id}', { path: { id }, body }));
				} else {
					await firstValueFrom(this.api.post('/api/products', { body }));
				}
			} catch (error) {
				return serverErrors(error, fields);
			}
			await this.router.navigate(['/products']);
			return undefined;
		});
	}

	protected async delete(): Promise<void> {
		const id = this.id();
		if (id) {
			await firstValueFrom(this.api.delete('/api/products/{id}', { path: { id } }));
			await this.router.navigate(['/products']);
		}
	}
}
