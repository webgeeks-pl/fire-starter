import { CurrencyPipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { ApiClient } from '../../core/api-client';

@Component({
	selector: 'app-products',
	imports: [CurrencyPipe, RouterLink],
	template: `
		<div class="toolbar">
			<h1>Products</h1>
			<a routerLink="new" class="button">New product</a>
		</div>

		@if (products.isLoading()) {
			<p>Loading…</p>
		} @else if (products.error()) {
			<p role="alert">Couldn't load products. Is the API running? Try <code>just dev</code>.</p>
		} @else {
			<ul class="list">
				@for (product of products.value(); track product.id) {
					<li>
						<a [routerLink]="[product.id]">{{ product.name }}</a>
						<span>{{ product.price | currency }}</span>
					</li>
				} @empty {
					<li>No products yet.</li>
				}
			</ul>
		}
	`,
	styles: `
		.toolbar { display: flex; align-items: center; justify-content: space-between; }
		.list { list-style: none; padding: 0; }
		.list li { display: flex; justify-content: space-between; padding: 0.5rem 0; border-bottom: 1px solid #e5e5e5; }
		.button { padding: 0.5rem 1rem; border-radius: 0.375rem; background: #ea580c; color: white; text-decoration: none; }
	`,
})
export class Products {
	private readonly api = inject(ApiClient);

	protected readonly products = rxResource({ stream: () => this.api.get('/api/products') });
}
