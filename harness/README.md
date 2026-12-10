# What the server's addons add, recorded

`recorded/` holds what portal-api answered the web about the server's addons
([addons in the apps](https://github.com/zaentrum/zaentrum/blob/main/spec/chino/addons.md)),
with the [sample addon](https://github.com/zaentrum/sample-addon) installed and
its contributions approved. The tests in `src/lib` read them. Each file is one
answer: the request, the status, the headers the web reads (`etag`,
`content-type`, `cache-control`) and the body, as it came.

| File | What |
|---|---|
| `list.json` | `GET /api/portal/contributions/chino?schema=1`: the sample's six contributions, a group in search, two sections on a title's page, two pages and a page for one thing, with the list's tag |
| `list-unchanged.json` | the same, asked again with `If-None-Match`: `304` |

## Recording them again

portal-api and the sample addon run locally, against a throwaway Postgres;
portal-api reads a title for a section at a catalog, here any stand-in that
answers `GET /api/v1/items/{id}` with `{"id", "type", "externalIds": {"tmdb"}}`.
Without `OIDC_ISSUER` portal-api checks no sign-in, and every caller is the
same admin:

```sh
openssl ecparam -name prime256v1 -genkey -noout -out pass-key.pem   # the key portal-api signs passes with
(cd sample-addon && PORT=8081 ADDON_KEY=sample PORTAL_API_URL=http://localhost:8080 go run .)
(cd zaentrum-portal/server && PORT=8080 PG_URL='postgres://localhost:5432/portal' \
  PORTAL_PASS_KEY_FILE=$PWD/pass-key.pem PORTAL_KATALOG_API_URL=http://localhost:8082 go run ./cmd/server)
# install the sample: the check, then the install that approves what the check listed
curl -s -X POST localhost:8080/api/portal/addons -d '{"proxyUrl":"http://localhost:8081","dryRun":true}'   # its manifestSha256
curl -s -X POST localhost:8080/api/portal/addons \
  -d '{"proxyUrl":"http://localhost:8081","approveContributions":true,"manifestSha256":"<the check'"'"'s>"}'
PORTAL=http://localhost:8080 node harness/record.mjs
```
