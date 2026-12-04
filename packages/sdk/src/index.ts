// @arcosmos/sdk: the Arcosmos API from TypeScript. Its methods mirror the API's routes, its
// types come from the API's OpenAPI document, and its answers are the API's JSON as sent, with
// helpers that turn values into @arcosmos/astronomy's quantities and coordinates.
export type { ErrorDetails, Operations, Schemas } from './api.ts'
export { OPERATIONS } from './api.ts'
export {
  Client, type ClientOptions, DEFAULT_BASE_URL, type Input, type OperationId, type Output, type Quota, type RequestOptions,
} from './client.ts'
export { type AnyErrorCode, ArcosmosError, ConnectionError, type DetailsOf, type ErrorCode } from './errors.ts'
export { type PositionLike, type SkyMotion, quantity, skyCoord } from './helpers.ts'
export { type PageLike, Paged } from './paging.ts'
export { Arcosmos, type MatchInput } from './resources.ts'
