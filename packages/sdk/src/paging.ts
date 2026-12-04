// A paged list: awaited, it is its first page; iterated, it is every result across the pages,
// following `metadata.page.next_cursor` until the last.

/** A page of a list, as the API sends one. */
export interface PageLike<T> {
  data: T[]
  metadata: { page: { next_cursor: string | null } }
}

/**
 * A request for a paged list. `await` it for the first page, as the API sends it, or iterate
 * it for every result across the pages:
 *
 * ```ts
 * const first = await astro.stars.search({ distance_max: '10 pc' })
 * for await (const star of astro.stars.search({ distance_max: '10 pc' })) { ... }
 * ```
 *
 * Nothing is requested until it is awaited or iterated, and the first page is requested once.
 */
export class Paged<R extends PageLike<unknown>> implements PromiseLike<R>, AsyncIterable<R['data'][number]> {
  readonly #fetchPage: (cursor: string | undefined) => Promise<R>
  #first: Promise<R> | undefined

  /** @internal The client makes these; `fetchPage` asks for the page after a cursor, or the first. */
  constructor(fetchPage: (cursor: string | undefined) => Promise<R>) {
    this.#fetchPage = fetchPage
  }

  #firstPage(): Promise<R> {
    this.#first ??= this.#fetchPage(undefined)
    return this.#first
  }

  then<A = R, B = never>(
    onFulfilled?: ((page: R) => A | PromiseLike<A>) | null,
    onRejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): Promise<A | B> {
    return this.#firstPage().then(onFulfilled, onRejected)
  }

  /** Every page in turn, the first included. */
  async *pages(): AsyncGenerator<R, void, undefined> {
    let page = await this.#firstPage()
    yield page
    while (page.metadata.page.next_cursor !== null) {
      page = await this.#fetchPage(page.metadata.page.next_cursor)
      yield page
    }
  }

  /** Every result across the pages, in the API's order. Same as iterating the request itself. */
  async *all(): AsyncGenerator<R['data'][number], void, undefined> {
    for await (const page of this.pages()) yield* page.data as R['data'][number][]
  }

  [Symbol.asyncIterator](): AsyncGenerator<R['data'][number], void, undefined> {
    return this.all()
  }
}
