# Activepieces pieces

Community pieces for [Activepieces](https://github.com/activepieces/activepieces).

| Piece | npm | Description |
|---|---|---|
| [Azure DNS](packages/azure-dns) | [@krasiaa123/piece-azure-dns](https://www.npmjs.com/package/@krasiaa123/piece-azure-dns) | Manage public DNS zones and records in Azure DNS |
| [Schedule (Seconds)](packages/schedule-seconds) | [@krasiaa123/piece-schedule-seconds](https://www.npmjs.com/package/@krasiaa123/piece-schedule-seconds) | Run flows on intervals shorter than a minute |

## Build

Requires Node.js, git and [bun](https://bun.sh).

```bash
scripts/build.sh azure-dns
```

The script checks out Activepieces into `.build`, then builds, lints, tests and packs the piece. The package is written to `dist`.

## Release

1. Change `version` in the piece's `package.json`.
2. Run `scripts/build.sh <piece>`.
3. Run `npm publish dist/<file>.tgz --access public`.
4. Commit, then tag it as `<piece>-v<version>`.

## License

[MIT](LICENSE). The Azure DNS icon belongs to Microsoft and is not covered by it.
