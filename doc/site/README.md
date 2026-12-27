# Sumi site

The static SvelteKit site uses [Alef UI](https://github.com/elifba/alef/blob/v0.6.1/doc/ui.md) for the landing page and
theme. It reads the [SVGX examples](../examples) from the same files as the CLI. Keep Svelte and the browser compiler in
this private package.

## Build and preview

The [Site workflow](../../.github/workflows/site.yml) builds and tests pull requests and pushes to `main`. After a
successful build on `main`, GitHub Pages publishes the site at [sumi.alef.tr](https://sumi.alef.tr/).

Run these commands from the Sumi repository root with Node 26 or later.

```sh
npm run setup
npm run site
(cd .local/var/js/site && node_modules/vite/bin/vite.js preview)
```

The [build script](build.ts) copies the site into `.local/var/js/site/`, installs its locked dependencies and unpacks
the local Sumi package. The browser uses its built exports. The script also copies the CLI code that identifies the
final SVGX expression. The site uses its own TypeScript compiler and configuration.

Serve the contents of `.local/var/js/site/build/` at the root of a static HTTP host. No application server is necessary.
The build creates Brotli (`.br`) and gzip (`.gz`) copies of pages and assets. Configure the host to select a copy from
the browser's `Accept-Encoding` header and send the matching `Content-Encoding` header. Send `Vary: Accept-Encoding` so
caches keep the versions separate.

To try a local Alef UI archive, set `ALEF_PACKAGE` to its path. Only the staged package files change.

```sh
ALEF_PACKAGE=../alef/.local/var/js/elifba-alef-0.6.1.tgz npm run site
```

## Presentation

Use the Compact logo in the header with the curve from [logo.svgx](../examples/logo.svgx) and a stroke width of 4.
Center the rosette and its SVGX source above the heading and actions. Keep the hero and example grid on the same column
boundaries. Use the Alef sans-serif font for card titles. Use title case for headings and preserve the case of code
identifiers. Use color for links and a visible indicator for keyboard focus. Keep links free of underlines in all
states.

On the home page, select the header logo to replay the entrance. Select the rosette to pause or resume the animation.
Double-click it to return to the first frame. Press `/` to focus the search field. Use the arrow keys to select search
results or to switch between the preview, SVGX and SVG tabs. The gallery loads syntax-highlighted SVGX and SVG listings
lazily when a code tab is opened, without requesting raw example files. Keep the original line breaks in code cards and
editors. Scroll horizontally to read long lines.

The [API Reference](src/lib/reference.ts) groups links by task and lists entries in alphabetical order under a single
sticky A–Z index. Static code blocks are pre-highlighted during build. Expand an entry to load and edit its example in
place. Each entry keeps its edits when you collapse it. Without JavaScript, the link opens the standalone example.

Start at [Docs](src/routes/docs/+page.svelte). Edit [guides and section names](src/lib/guides.ts) for Drawing, Layout,
Math, Geometry, Variants, Inspect and Agents. Search uses the same names, API entries and example titles. The
[publisher](publish.ts) builds Markdown pages, `/llms.txt` and `/llms-full.txt`. The site build checks the API samples
and their shared inputs against the packed Prelude and verifies example links with the AST.

Edit the [Sumi skill](../../etc/agents/skills/sumi/SKILL.md) and its task references under `etc/agents/skills/sumi/`.
Keep its runnable examples there so agents can use them offline. The site copies the packaged skill to `/skills/sumi/`
and offers `/skills/sumi.tar.gz` for installation. The full text includes all references and example sources. Keep links
in the skill relative so the same directory works in a checkout, in the package and on the site.

The [Geometry guide](src/routes/docs/[topic]/+page.svelte) renders the same prose stored in
[guides.ts](src/lib/guides.ts) as the Markdown output, with interactive editors for
[Bearings](../examples/bearings.svgx) and [Bézier](../examples/bezier.svgx). Keep the instructions and the example
parameters in sync. The [site test](site.test.ts) runs the guide's code samples together in reading order. Keep each
sample usable with the declarations from the preceding samples.

## Edit and check examples

Add a standalone SVGX file to [doc/examples](../examples). Use Style defaults for the light Profile and a `dark` Profile
for the dark Profile. Keep mask colors that control visibility fixed. The build checks that the two Profiles change the
appearance and preserve the geometry. The preview, SVG tab and download use the selected Profile. Without JavaScript,
the preview and download follow the system color scheme.

Each example can use the Prelude, the Sumi root, math and geometry modules, and direct sibling SVGX imports such as
`import { Logo, palette } from "logo"`. The Parameters tab in the source card shows inputs for scalar, boolean, choice,
text, color and compound parameters. Select Run (or press `Ctrl/Cmd+Enter`) to apply changes. Explicit colors override
both Profiles. Switching Profiles preserves edits. Edited source runs with its own defaults. Reset restores the original
source and values. The editor keeps changes in memory until the visitor resets the example or leaves the page.

Keep sibling imports with the example when you run it outside the site. [Logos](../examples/logos.svgx) reads the height
of the curve in [Logo](../examples/logo.svgx). [Arches](../examples/arches.svgx) uses the stroke and slant from
[Arch](../examples/arch.svgx). In the API Reference, open `Tile.rows` and change Span from 45 to 46 mm. The first
practice row appears below the model. See [Drawing authoring](../spec/authoring.md#measure-a-definition) for the
measurement and [the CLI](../spec/cli.md#render) for full-scale Proofs on separate paper.

The branch geometry in [Snowflake](../examples/snowflake.svgx) comes from
[SVG Tutorial](https://svg-tutorial.com/svg/use).

Run `npm run site:test` with Playwright Chromium installed. The build checks the API Reference against the Prelude and
type-checks each usage. Browser tests compare downloads in both Profiles with `svgx`, check the parameter and source
controls, and read an example with JavaScript disabled.

## Browser execution

Only Run loads the compiler. Sucrase transpiles the edited SVGX without type checking. Each run uses a temporary worker
inside a sandboxed frame with an opaque origin. Its content security policy blocks network access. Execution stops after
five seconds. The page validates both SVGs through `@elifba/sumi/derender` and `DOMPurify` before it offers either for
download. It displays the result as an image. Keep executable example code and returned markup out of the page DOM.

Alef UI bundles Public Sans and EB Garamond under the SIL Open Font License.
