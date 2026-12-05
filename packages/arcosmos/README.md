# arcosmos

The Arcosmos API client for TypeScript, under its plain npm name. It is
[`@arcosmos/sdk`](https://www.npmjs.com/package/@arcosmos/sdk), re-exported whole and released at
the same version, so either name gives the same client:

```sh
npm install arcosmos
```

```ts
import { Arcosmos } from 'arcosmos' // the same as from '@arcosmos/sdk'

const astro = new Arcosmos() // reads ARCOSMOS_API_KEY
const { data: proxima } = await astro.objects.get('Proxima Centauri')
```

Get a key at https://arcosmos.space/api-keys. The SDK's
[README](https://github.com/Arcvos/arcosmos/tree/master/packages/sdk#readme) documents it, and
the [API reference](https://api.arcosmos.space/api/v1/docs) every route.

## License

Apache License 2.0, in `LICENSE`. The rest of the Arcosmos repository is under other licenses:
its `LICENSING.md` lists them.
