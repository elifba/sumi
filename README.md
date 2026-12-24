# Sumi

Sumi turns TypeScript, TSX and SVGX into deterministic SVG. Build a drawing once, vary its inputs and measure the result
in millimeters. The engine runs without React or a browser.

[Guides](https://sumi.alef.tr/docs/) · [Examples](https://sumi.alef.tr/examples/) · [API](https://sumi.alef.tr/api/) ·
[Agents](https://sumi.alef.tr/docs/agents/)

## Install from source

Use Node.js 26 or later and npm. Keep optional dependencies enabled for the CLI, the TypeScript mapper and the Node
register hook. Library-only consumers can omit the CLI parser and transformer with `--omit=optional`.

These commands install `sumi` and `svgx` on your PATH.

```sh
git clone https://github.com/elifba/sumi.git
cd sumi
npm run setup
npm run pack
npm install --global .local/var/js/pkg/elifba-sumi-*.tgz
```

## Try a drawing

The two arches share one input. Change their rise from 4 to 6 mm, then inspect the rotated copy with the same input.

```sh
svgx etc/agents/skills/sumi/examples/crown.svgx --set rise=6 > crown.svg
sumi inspect etc/agents/skills/sumi/examples/crown.svgx 'nodes(#copy)' --set rise=6
```

## Install the agent skill

For [Codex](https://developers.openai.com/codex/skills/), link the whole skill from the repository root. Keep the
checkout in place so the link follows updates to the instructions, references and runnable examples.

```sh
mkdir -p "$HOME/.agents/skills"
ln -s "$PWD/etc/agents/skills/sumi" "$HOME/.agents/skills/"
```

For other agents, copy `etc/agents/skills/sumi` into the agent's skills directory. The npm package includes the same
folder under `skills/sumi`. Agents can also read the [index](https://sumi.alef.tr/llms.txt) or the
[full guide](https://sumi.alef.tr/llms-full.txt).

Try asking “In the Crown example, can you lower just the bottom tip by 2 mm? Show me what else would move before you
edit anything.”
