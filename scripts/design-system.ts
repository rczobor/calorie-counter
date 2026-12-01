/**
 * Builds the files of the Calorie Counter design system (a Claude "Design
 * System" artifact) from the app's code, into
 * node_modules/.cache/design-system/project:
 *
 * - tokens.json from the token blocks of src/styles.css
 * - components/bundle.js and bundle.css: the real components, compiled
 * - components/lib: React as two classic scripts
 * - fonts: the Inter files the app loads
 * - everything under design-system/project, copied as written
 *
 * `--preview` also serves a local stand-in for the artifact's preview frames,
 * in light and dark, at http://127.0.0.1:4174/check/index.html.
 * See design-system/README.md.
 */
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  cpSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { dirname, extname, join, relative, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

type Themed = string | { light: string; dark: string }
type Token = { name: string; value: Themed; usage: string }
type TypeStyle = {
  name: string
  fontSize: string
  lineHeight: string | number
  letterSpacing: string
  fontWeight: number
  /** The specimen text on the artifact's Typography view. */
  sample?: string
  usage: string
}
type Font = {
  family: string
  file: string
  weight: string
  style: string
  unicodeRange: string
}
type Manifest = {
  namespace: string
  /** `card: false` exports a module without listing it as a component. */
  components: { name: string; source: string; card?: boolean }[]
  /** lucide icons exported as `icons`, for the previews. */
  icons: string[]
}

// Tailwind's spacing scale is one 0.25rem unit; these are the steps the
// layouts use most, published as named tokens.
const SPACING_UNIT_REM = 0.25
const SPACING_STEPS = [1, 2, 3, 4, 5, 6, 8]
const TAILWIND_TEXT_STEPS = ['xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl']
const FONT_FILES = [
  'inter-latin-opsz-normal.woff2',
  'inter-latin-ext-opsz-normal.woff2',
]

/** A top-level block with no nested braces, such as `:root { … }`. */
export function cssBlock(css: string, start: RegExp) {
  const from = css.search(start)
  if (from < 0) throw new Error(`No block matches ${start}`)
  const open = css.indexOf('{', from)
  const close = css.indexOf('\n}', open)
  return { from, to: close + 2, body: css.slice(open + 1, close) }
}

/** `--name: value;` pairs, comments dropped and whitespace collapsed. */
export function declarations(body: string) {
  const found = new Map<string, string>()
  const code = body.replace(/\/\*[\s\S]*?\*\//g, '')
  for (const [, name, raw] of code.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) {
    found.set(
      name,
      raw
        .replace(/\s+/g, ' ')
        .replace(/\(\s+/g, '(')
        .replace(/\s+\)/g, ')')
        .trim(),
    )
  }
  return found
}

/**
 * The stylesheet's tokens in the artifact's shape. Every token needs a usage
 * note in `usage` (type styles under `type:<name>`, with an optional
 * `sample:<name>`); a missing note fails the build, so a new variable cannot
 * be published unexplained.
 */
export function parseTokens(css: string, usage: Record<string, string>) {
  const light = declarations(cssBlock(css, /^:root \{/m).body)
  const dark = declarations(cssBlock(css, /^\.dark \{/m).body)
  const theme = declarations(cssBlock(css, /^@theme \{/m).body)
  const inline = declarations(cssBlock(css, /^@theme inline \{/m).body)

  const missing: string[] = []
  const note = (key: string) => {
    if (!usage[key]) missing.push(key)
    return usage[key] ?? ''
  }
  const literal = (value: string) => {
    const alias = /^var\(--([\w-]+)\)$/.exec(value)?.[1]
    return alias ? (light.get(alias) ?? value) : value
  }

  for (const name of dark.keys()) {
    if (!light.has(name)) throw new Error(`--${name} is set only in .dark`)
  }

  const color: Token[] = []
  const shadow: Token[] = []
  const radius: Token[] = []
  for (const [name, value] of light) {
    const night = dark.get(name)
    const token = {
      name,
      value: night === undefined ? value : { light: value, dark: night },
      usage: note(name),
    }
    if (name === 'radius') radius.push(token)
    // A shadow has lengths; `glass-shadow` is only that shadow's colour.
    else if (/\d(px|rem)\b/.test(value)) shadow.push(token)
    else color.push(token)
  }
  for (const [name, value] of inline) {
    if (!name.startsWith('radius-')) continue
    radius.push({ name, value: literal(value), usage: note(name) })
  }
  radius.sort(
    (a, b) => parseFloat(String(a.value)) - parseFloat(String(b.value)),
  )

  const style = (key: string, name: string): TypeStyle => {
    const lineHeight = theme.get(`text-${key}--line-height`) ?? ''
    return {
      name,
      fontSize: theme.get(`text-${key}`) ?? '',
      lineHeight: /^[\d.]+$/.test(lineHeight) ? Number(lineHeight) : lineHeight,
      letterSpacing: theme.get(`text-${key}--letter-spacing`) ?? '0em',
      fontWeight: Number(theme.get(`text-${key}--font-weight`) ?? 400),
      sample: usage[`sample:${name}`],
      usage: note(`type:${name}`),
    }
  }
  const sizes = [...theme.keys()]
    .filter((key) => key.startsWith('text-') && !key.includes('--'))
    .map((key) => key.slice('text-'.length))
  const named = sizes.filter((key) => !TAILWIND_TEXT_STEPS.includes(key))
  const namedSizes = new Set(named.map((key) => theme.get(`text-${key}`)))
  // Tailwind steps that have no named equal (lg, 2xl) keep their class name.
  const between = sizes.filter(
    (key) =>
      TAILWIND_TEXT_STEPS.includes(key) &&
      !namedSizes.has(theme.get(`text-${key}`)),
  )

  const typeGroups = [
    {
      name: 'iOS scale',
      family: 'sans',
      styles: named.map((key) => style(key, key)),
    },
    {
      name: 'In-between sizes',
      family: 'sans',
      styles: between.map((key) => style(key, `text-${key}`)),
    },
  ]

  const spacing = SPACING_STEPS.map((step) => ({
    name: `space-${step}`,
    value: `${step * SPACING_UNIT_REM}rem`,
    usage: note(`space-${step}`),
  }))

  // Last, once every family has asked for its notes.
  if (missing.length) {
    throw new Error(
      `design-system/usage.json has no note for: ${missing.join(', ')}`,
    )
  }
  return {
    color,
    shadow,
    radius,
    spacing,
    fontSans: theme.get('font-sans') ?? '',
    typeGroups,
  }
}

// Previews only: a padded stage on the page colour, without the app's
// night-sky gradient squeezed into a card.
const STAGE_CSS = `
html:has(.ds-stage) body {
  background-image: none;
  margin: 0;
}
.ds-stage {
  min-height: 100vh;
  align-content: flex-start;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem;
  padding: 1rem;
  background: var(--background);
  color: var(--foreground);
}
.ds-stage-cell {
  background: var(--card);
}
.ds-stage-column {
  flex-wrap: nowrap;
  flex-direction: column;
  align-items: stretch;
}
`

/**
 * The app's stylesheet as the artifact needs it: without the token blocks and
 * the font import (tokens.json owns those, so a value edited on the artifact's
 * page wins), and with dark keyed on the page's `data-theme` attribute instead
 * of the app's `.dark` class. `sources` are the folders Tailwind scans,
 * relative to where the stylesheet is compiled.
 */
export function designSystemStylesheet(css: string, sources: string[]) {
  const root = cssBlock(css, /^:root \{/m)
  const dark = cssBlock(css, /^\.dark \{/m)
  if (root.from > dark.from) throw new Error(':root must come before .dark')
  let out = css.slice(0, dark.from) + css.slice(dark.to)
  out = out.slice(0, root.from) + out.slice(root.to)

  const swap = (pattern: RegExp, replacement: string) => {
    if (!pattern.test(out)) throw new Error(`styles.css has no ${pattern}`)
    out = out.replace(pattern, replacement)
  }
  swap(
    /@import 'tailwindcss';/,
    [
      "@import 'tailwindcss' source(none);",
      ...sources.map((source) => `@source "${source}";`),
    ].join('\n'),
  )
  swap(/@import '@fontsource-variable\/inter\/opsz\.css';\r?\n/, '')
  swap(/\.dark\b/g, '[data-theme="dark"]')
  return out + STAGE_CSS
}

type Tokens = ReturnType<typeof parseTokens>

/** What the artifact's page compiles from tokens.json, for the local check. */
export function localTokensCss(tokens: Tokens, fonts: Font[]) {
  const themed = [...tokens.color, ...tokens.shadow]
  const line = (name: string, value: string) => `  --${name}: ${value};`
  const first = themed.map((token) =>
    line(
      token.name,
      typeof token.value === 'string' ? token.value : token.value.light,
    ),
  )
  const night = themed.flatMap((token) =>
    typeof token.value === 'string' ? [] : [line(token.name, token.value.dark)],
  )
  const fixed = [...tokens.spacing, ...tokens.radius].map((token) =>
    line(token.name, String(token.value)),
  )
  const faces = fonts.map(
    (font) =>
      `@font-face { font-family: '${font.family}'; src: url(../project/${font.file}) format('woff2'); font-weight: ${font.weight}; font-style: ${font.style}; unicode-range: ${font.unicodeRange}; }`,
  )
  return [
    `:root, [data-theme="light"] {\n${first.join('\n')}\n}`,
    `[data-theme="dark"] {\n${night.join('\n')}\n}`,
    `:root {\n${fixed.join('\n')}\n  --font-sans: ${tokens.fontSans};\n}`,
    ...faces,
    '',
  ].join('\n')
}

/** A preview's body inside a document that preloads what the artifact does. */
export function checkPage(preview: string, theme: 'light' | 'dark') {
  const body = /<body>([\s\S]*)<\/body>/.exec(preview)?.[1]
  if (body === undefined) throw new Error('Preview has no <body>')
  const style = /<style>[\s\S]*?<\/style>/.exec(preview)?.[0] ?? ''
  const components = '../project/components'
  return `<!doctype html>
<html lang="en" data-theme="${theme}">
<head>
<meta charset="utf-8">
<link rel="stylesheet" href="tokens.css">
<link rel="stylesheet" href="${components}/bundle.css">
${style}
<script src="${components}/lib/react.production.min.js"></script>
<script src="${components}/lib/react-dom.production.min.js"></script>
<script src="${components}/bundle.js"></script>
</head>
<body>${body}</body>
</html>
`
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const AUTHORED = join(ROOT, 'design-system')
const CACHE = join(ROOT, 'node_modules', '.cache', 'design-system')
const OUT = join(CACHE, 'project')
const WORK = join(CACHE, 'work')
const CHECK = join(CACHE, 'check')
const posix = (path: string) => path.split(sep).join('/')
const readJson = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim()

function copyFonts(): Font[] {
  const inter = join(ROOT, 'node_modules', '@fontsource-variable', 'inter')
  const faces = readFileSync(join(inter, 'opsz.css'), 'utf8').split(
    '@font-face',
  )
  mkdirSync(join(OUT, 'fonts'), { recursive: true })
  return FONT_FILES.map((file) => {
    const face = faces.find((rule) => rule.includes(`./files/${file})`))
    if (!face) throw new Error(`No @font-face for ${file}`)
    const read = (property: string) =>
      new RegExp(`${property}:\\s*([^;]+);`).exec(face)?.[1].trim() ?? ''
    copyFileSync(join(inter, 'files', file), join(OUT, 'fonts', file))
    return {
      family: 'Inter Variable',
      file: `fonts/${file}`,
      weight: read('font-weight'),
      style: read('font-style'),
      unicodeRange: read('unicode-range').replace(/,/g, ', '),
    }
  })
}

async function bundle(manifest: Manifest, css: string) {
  const { build } = await import('vite')
  const { default: tailwindcss } = await import('@tailwindcss/vite')
  mkdirSync(WORK, { recursive: true })
  const write = (name: string, text: string) =>
    writeFileSync(join(WORK, name), text)
  const source = (path: string) =>
    posix(join(ROOT, path)).replace(/\.tsx?$/, '')

  write(
    'design-system.css',
    designSystemStylesheet(css, [
      posix(relative(WORK, join(ROOT, 'src'))),
      posix(relative(WORK, join(AUTHORED, 'project', 'components'))),
    ]),
  )
  write(
    'entry.ts',
    [
      "import './design-system.css'",
      ...new Set(
        manifest.components.map((c) => `export * from '${source(c.source)}'`),
      ),
      "export * as icons from './icons'",
      '',
    ].join('\n'),
  )
  write(
    'icons.ts',
    [
      `export { ${manifest.icons.join(', ')} } from 'lucide-react'`,
      `export { EstimateGlyph } from '${source('src/components/nutrition/estimate-notice.tsx')}'`,
      '',
    ].join('\n'),
  )
  // The components read React from the page's globals, so a consumer's own
  // React and the bundle's are one copy.
  write('react-global.cjs', 'module.exports = window.React\n')
  write('react-dom-global.cjs', 'module.exports = window.ReactDOM\n')
  write(
    'jsx-runtime.js',
    `import React from './react-global.cjs'
export const Fragment = React.Fragment
export function jsx(type, props, key) {
  return React.createElement(type, key === undefined ? props : { ...props, key })
}
export const jsxs = jsx
export const jsxDEV = jsx
`,
  )
  write('react-lib.js', "import React from 'react'\nwindow.React = React\n")
  write(
    'react-dom-lib.js',
    "import ReactDOM from 'react-dom'\nimport { createRoot, hydrateRoot } from 'react-dom/client'\nwindow.ReactDOM = { ...ReactDOM, createRoot, hydrateRoot }\n",
  )

  const reactGlobal = join(WORK, 'react-global.cjs')
  const shared = {
    configFile: false,
    root: ROOT,
    logLevel: 'error',
    publicDir: false,
    define: { 'process.env.NODE_ENV': '"production"' },
  } as const
  const lib = (entry: string, fileName: string, name: string) => ({
    outDir: join(WORK, 'dist'),
    emptyOutDir: false,
    minify: true,
    lib: {
      entry: join(WORK, entry),
      formats: ['iife' as const],
      name,
      fileName: () => fileName,
      cssFileName: 'bundle',
    },
  })
  await build({ ...shared, build: lib('react-lib.js', 'react.js', 'ReactLib') })
  await build({
    ...shared,
    resolve: { alias: [{ find: /^react$/, replacement: reactGlobal }] },
    build: lib('react-dom-lib.js', 'react-dom.js', 'ReactDomLib'),
  })
  await build({
    ...shared,
    plugins: [tailwindcss()],
    resolve: {
      alias: [
        { find: /^@\//, replacement: `${posix(join(ROOT, 'src'))}/` },
        {
          find: /^react\/jsx-(dev-)?runtime$/,
          replacement: join(WORK, 'jsx-runtime.js'),
        },
        { find: /^react$/, replacement: reactGlobal },
        {
          find: /^react-dom$/,
          replacement: join(WORK, 'react-dom-global.cjs'),
        },
      ],
    },
    build: lib('entry.ts', 'bundle.js', manifest.namespace),
  })

  // Consumers inline these files, so neither may close its own element.
  const built = (file: string, forbidden: RegExp) => {
    const text = readFileSync(join(WORK, 'dist', file), 'utf8')
    if (forbidden.test(text)) throw new Error(`${file} holds ${forbidden}`)
    return text
  }
  const script = /<\/script|<!--/i
  const components = join(OUT, 'components')
  mkdirSync(join(components, 'lib'), { recursive: true })
  writeFileSync(
    join(components, 'lib', 'react.production.min.js'),
    built('react.js', script),
  )
  writeFileSync(
    join(components, 'lib', 'react-dom.production.min.js'),
    built('react-dom.js', script),
  )
  const header = JSON.stringify({
    format: 4,
    namespace: manifest.namespace,
    components: manifest.components
      .filter((component) => component.card !== false)
      .map(({ name }) => ({ name })),
  })
  writeFileSync(
    join(components, 'bundle.js'),
    `/* @ds-bundle: ${header} */\n${built('bundle.js', script)}\nwindow.${manifest.namespace} = ${manifest.namespace};\n`,
  )
  writeFileSync(
    join(components, 'bundle.css'),
    built('bundle.css', /<\/style/i),
  )
}

function files(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? files(join(directory, entry.name))
      : [join(directory, entry.name)],
  )
}

function writeCheckPages(tokens: Tokens, fonts: Font[]) {
  mkdirSync(CHECK, { recursive: true })
  writeFileSync(join(CHECK, 'tokens.css'), localTokensCss(tokens, fonts))
  const components = join(OUT, 'components')
  const rows = readdirSync(components)
    .filter((name) => existsSync(join(components, name, 'preview.html')))
    .map((name) => {
      const preview = readFileSync(
        join(components, name, 'preview.html'),
        'utf8',
      )
      const height = /height=(\d+)/.exec(preview)?.[1] ?? '120'
      for (const theme of ['light', 'dark'] as const) {
        writeFileSync(
          join(CHECK, `${name}-${theme}.html`),
          checkPage(preview, theme),
        )
      }
      return `<h2>${name}</h2><div><iframe src="${name}-light.html" height="${height}"></iframe><iframe src="${name}-dark.html" height="${height}"></iframe></div>`
    })
  writeFileSync(
    join(CHECK, 'index.html'),
    `<!doctype html><meta charset="utf-8"><title>Design system check</title><style>body{font:13px system-ui;margin:12px;background:#ddd}h2{margin:14px 0 4px;font-size:13px}div{display:grid;grid-template-columns:1fr 1fr;gap:8px}iframe{width:100%;border:0}</style>\n${rows.join('\n')}\n`,
  )
}

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
}

function serve() {
  createServer((request, response) => {
    // The built file names are plain ASCII, so the path needs no decoding.
    const file = join(CACHE, (request.url ?? '/').split('?')[0])
    if (
      !file.startsWith(CACHE) ||
      !existsSync(file) ||
      statSync(file).isDirectory()
    ) {
      response.writeHead(404).end('Not found')
      return
    }
    response.writeHead(200, {
      'content-type':
        CONTENT_TYPES[extname(file)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    })
    createReadStream(file).pipe(response)
  }).listen(4174, '127.0.0.1', () => {
    console.log('Check: http://127.0.0.1:4174/check/index.html')
  })
}

export async function buildDesignSystem({ preview = false } = {}) {
  const css = readFileSync(join(ROOT, 'src', 'styles.css'), 'utf8')
  const manifest: Manifest = readJson(join(AUTHORED, 'components.json'))
  const tokens = parseTokens(css, readJson(join(AUTHORED, 'usage.json')))

  rmSync(OUT, { recursive: true, force: true })
  cpSync(join(AUTHORED, 'project'), OUT, { recursive: true })
  const fonts = copyFonts()
  const repo = /github\.com[:/](.+?)(\.git)?$/.exec(
    git('remote', 'get-url', 'origin'),
  )?.[1]
  const sha = git('rev-parse', '--short', 'HEAD')
  writeFileSync(
    join(OUT, 'tokens.json'),
    `${JSON.stringify(
      {
        name: 'Calorie Counter',
        version: 1,
        color: {
          themes: [
            { id: 'light', name: 'Light' },
            { id: 'dark', name: 'Dark' },
          ],
          tokens: tokens.color,
        },
        type: {
          fonts,
          families: { sans: tokens.fontSans },
          groups: tokens.typeGroups,
        },
        spacing: { tokens: tokens.spacing },
        radius: { tokens: tokens.radius },
        shadow: { tokens: tokens.shadow },
        // A provenance note the artifact keeps; never an input.
        meta: {
          source: 'github',
          repo,
          ref: `${git('rev-parse', '--abbrev-ref', 'HEAD')}@${sha}`,
          paths: {
            tokens: ['src/styles.css', 'design-system/usage.json'],
            fonts: ['node_modules/@fontsource-variable/inter/files/'],
            assets: ['public/pwa-icon.svg', 'public/maskable-icon-512x512.png'],
            docs: ['design-system/project/'],
          },
          components: Object.fromEntries(
            manifest.components.map(({ name, source }) => [name, source]),
          ),
          synced: new Date().toISOString().slice(0, 10),
        },
      },
      null,
      1,
    )}\n`,
  )
  await bundle(manifest, css)

  // What to hand the Artifact tool as `files`, with `root` set to the cache
  // folder. TypeScript declarations are only served as plain text.
  const publish = Object.fromEntries(
    files(OUT).map((file) => {
      const path = posix(relative(CACHE, file))
      return [
        path,
        path.endsWith('.ts') ? { from: path, contentType: 'text/plain' } : path,
      ]
    }),
  )
  writeFileSync(
    join(CACHE, 'publish-files.json'),
    `${JSON.stringify(publish, null, 1)}\n`,
  )
  console.log(
    `Built ${Object.keys(publish).length} files in ${posix(relative(ROOT, OUT))}: ${tokens.color.length} colours, ${manifest.components.filter((c) => c.card !== false).length} components.`,
  )

  if (preview) {
    writeCheckPages(tokens, fonts)
    serve()
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await buildDesignSystem({ preview: process.argv.includes('--preview') })
}
