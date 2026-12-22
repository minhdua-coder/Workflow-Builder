# elkjs 0.12.2

`elk.bundled.js` and `LICENSE.md` are unchanged copies from the official npm package [`elkjs`](https://www.npmjs.com/package/elkjs) 0.12.2
(`lib/elk.bundled.js`). Used by the **Arrange** button only, see `docs/arrange.md`.

* License: EPL-2.0 OR GPL-3.0-or-later (`LICENSE.md`)
* Source code: https://github.com/kieler/elkjs (JavaScript build) and https://github.com/eclipse-elk/elk (the layout algorithms)
* npm integrity of the package: `sha512-YC42gyUwsOeKWB/EVTr1abEnNhDEoz+qeLshCBufNW0qrJPcxk+/s1lih4Sbke4BOgjficJGvJ2D9jL/QTC/ew==`

To update: replace both files, and change the version and the `integrity` value in `ELK_SRC` (index.html):
`openssl dgst -sha384 -binary elk.bundled.js | openssl base64 -A`
