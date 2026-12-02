import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { paths } from '<%= contractPackage %>';
import type { Observable } from 'rxjs';

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
type Operation<P extends keyof paths, M extends Method> = NonNullable<paths[P][M]>;
type PathsWith<M extends Method> = {
	[P in keyof paths]: [NonNullable<paths[P][M]>] extends [never] ? never : P;
}[keyof paths];

type JsonOf<T> = T extends { content: { 'application/json': infer Body } } ? Body : never;
type Body<O> = O extends { requestBody: infer Request } ? JsonOf<Request> : never;
type PathParams<O> = O extends { parameters: { path: infer Params } } ? Params : never;
type Query<O> = O extends { parameters: { query?: infer Params } } ? Params : never;
type Response<O> = O extends { responses: infer Responses }
	? Responses extends { 200: infer Ok }
		? JsonOf<Ok>
		: Responses extends { 201: infer Created }
			? JsonOf<Created>
			: void
	: never;

type Options<O> = ([PathParams<O>] extends [never | undefined]
	? { path?: never }
	: { path: PathParams<O> }) &
	([Body<O>] extends [never] ? { body?: never } : { body: Body<O> }) & { query?: Query<O> };
type Args<O> = object extends Options<O> ? [options?: Options<O>] : [options: Options<O>];

/**
 * Calls the API with paths, bodies and responses checked against the generated contract, so a typo in a URL or a
 * changed DTO fails the build instead of failing at runtime.
 */
@Injectable({ providedIn: 'root' })
export class ApiClient {
	private readonly http = inject(HttpClient);

	get<P extends PathsWith<'get'>>(path: P, ...[options]: Args<Operation<P, 'get'>>) {
		return this.send<Response<Operation<P, 'get'>>>('GET', path, options);
	}

	post<P extends PathsWith<'post'>>(path: P, ...[options]: Args<Operation<P, 'post'>>) {
		return this.send<Response<Operation<P, 'post'>>>('POST', path, options);
	}

	put<P extends PathsWith<'put'>>(path: P, ...[options]: Args<Operation<P, 'put'>>) {
		return this.send<Response<Operation<P, 'put'>>>('PUT', path, options);
	}

	patch<P extends PathsWith<'patch'>>(path: P, ...[options]: Args<Operation<P, 'patch'>>) {
		return this.send<Response<Operation<P, 'patch'>>>('PATCH', path, options);
	}

	delete<P extends PathsWith<'delete'>>(path: P, ...[options]: Args<Operation<P, 'delete'>>) {
		return this.send<Response<Operation<P, 'delete'>>>('DELETE', path, options);
	}

	// Loosely typed on purpose: the public methods above already checked everything against the contract.
	private send<T>(
		method: string,
		path: string,
		options?: { path?: unknown; query?: unknown; body?: unknown },
	): Observable<T> {
		const pathParams = (options?.path ?? {}) as Record<string, unknown>;
		const url = path.replace(/\{(\w+)\}/g, (_, name: string) => encodeURIComponent(String(pathParams[name])));
		let params = new HttpParams();
		for (const [key, value] of Object.entries((options?.query ?? {}) as Record<string, unknown>)) {
			if (value !== undefined && value !== null) {
				params = params.set(key, String(value));
			}
		}
		return this.http.request<T>(method, url, { body: options?.body, params });
	}
}
