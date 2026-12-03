import { CurrencyPipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { HlmButton } from '@spartan-ng/helm/button';
import { ApiClient } from '../../core/api-client';

@Component({
	selector: 'app-products',
	imports: [CurrencyPipe, HlmButton, RouterLink],
	template: `
		<div class="flex items-center justify-between">
			<h1 class="text-2xl font-semibold">Products</h1>
			<a hlmBtn routerLink="new">New product</a>
		</div>

		@if (products.isLoading()) {
			<p class="mt-6">Loading…</p>
		} @else if (products.error()) {
			<p role="alert" class="mt-6 text-destructive">
				Couldn't load products. Is the API running? Try <code>just dev</code>.
			</p>
		} @else {
			<ul class="mt-6 divide-y">
				@for (product of products.value(); track product.id) {
					<li class="flex justify-between py-2">
						<a [routerLink]="[product.id]" class="hover:underline">{{ product.name }}</a>
						<span>{{ product.price | currency }}</span>
					</li>
				} @empty {
					<li class="py-2 text-muted-foreground">No products yet.</li>
				}
			</ul>
		}
	`,
})
export class Products {
	private readonly api = inject(ApiClient);

	protected readonly products = rxResource({ stream: () => this.api.get('/api/products') });
}
