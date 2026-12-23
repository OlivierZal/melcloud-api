import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'
import ts from 'typescript'

// The es2023 webview floor must cover exactly the browser-reachable
// closure: the flat modules the root barrel re-exports (each published
// under its own subpath) plus every module they reach through a VALUE,
// by an import, a re-export or a dynamic import, in whatever directory
// it lands. A file the closure reaches but the floor misses would ship
// API the phone engines lack without any lint saying so; a file the
// floor holds but the closure no longer reaches would pin the floor on
// dead scope. Both directions fail here. Two answers are compared, each
// from the tool that owns it: the lint says which files it floors,
// TypeScript which modules a file names.

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))

const SOURCES = 'src'

const ROOT_BARREL = 'src/index.ts'

// A flat module of `src`: the one shape the export map gives a subpath.
const FLAT_MODULE = /^src\/[^\/]+\.ts$/v

// The floor block is the one place the family runs `es-x`: a file whose
// resolved config carries some of its rules is a floor file, and every
// floor file carries the same ones.
const FLOOR_RULES = 'es-x/'

// A package is its own repository's to floor, so only what Node
// resolves inside this one is followed: a relative path, and a `#`
// subpath import.
const OWN_SPECIFIER = /^[#.]/v

// One statement per way a module names another, read as
// `src/page/sample.ts`.
const SAMPLE = `
import './side-effect.ts'
import whole from './default.ts'
import { named } from '../named.ts'
import { type Kept } from './inline-type.ts'
import type { Erased } from './erased.ts'
import { packaged } from 'a-package'
export { again } from './re-export.ts'
export * from './star.ts'
export type { ErasedAgain } from './erased-re-export.ts'
export type * from './erased-star.ts'
export const load = async () => [import('./dynamic.ts'), import('#own')]
`

interface Reference {
  readonly isErased: boolean
  readonly target: string
}

const byName = (left: string, right: string): number =>
  left.localeCompare(right)

const eslint = new ESLint({ cwd: REPO_ROOT })

const readRepoFile = (file: string): string =>
  readFileSync(path.join(REPO_ROOT, file), 'utf8')

const sources = readdirSync(path.join(REPO_ROOT, SOURCES), {
  encoding: 'utf8',
  recursive: true,
})
  .filter((file) => file.endsWith('.ts'))
  .map((file) => path.posix.join(SOURCES, file))

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const isOn = (entry: unknown): boolean => {
  const severity: unknown = Array.isArray(entry) ? entry[0] : entry
  return severity !== 0 && severity !== 'off'
}

const isOwn = (specifier: string): boolean => OWN_SPECIFIER.test(specifier)

// The floor rules a file is linted with, as one string.
const getFloorRules = async (file: string): Promise<string> => {
  const config: unknown = await eslint.calculateConfigForFile(file)
  const rules = isRecord(config) && isRecord(config.rules) ? config.rules : {}
  return Object.entries(rules)
    .filter(([id, entry]) => id.startsWith(FLOOR_RULES) && isOn(entry))
    .map(([id]) => id)
    .toSorted(byName)
    .join(' ')
}

// Every floor file, with the floor rules it carries.
const getFloor = async (): Promise<Map<string, string>> => {
  const linted = await Promise.all(
    sources.map(async (file) => [file, await getFloorRules(file)] as const),
  )
  return new Map(linted.filter(([, rules]) => rules !== ''))
}

// The module a node names, when it names one: an import, a re-export or
// a dynamic import.
const getSource = (node: ts.Node): ts.Expression | undefined => {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    return node.moduleSpecifier
  }
  return ts.isCallExpression(node) &&
    node.expression.kind === ts.SyntaxKind.ImportKeyword
    ? node.arguments.at(0)
    : undefined
}

// A declaration under `import type` or `export type` erases at emit and
// carries nothing. An inline `type` specifier does not erase its
// statement, which stays as an import of the module, and a dynamic
// import never erases.
const isErased = (node: ts.Node): boolean =>
  ts.isExportDeclaration(node)
    ? node.isTypeOnly
    : ts.isImportDeclaration(node) &&
      node.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword

// The modules of this repository a file names. A relative path is
// joined as it is written, the family spelling the `.ts` extension out;
// nothing here resolves a `#` import, so no floor holds one.
const getReferences = (file: string, text: string): Reference[] => {
  const references: Reference[] = []
  const visit = (node: ts.Node): void => {
    const source = getSource(node)
    if (
      source !== undefined &&
      ts.isStringLiteralLike(source) &&
      isOwn(source.text)
    ) {
      references.push({
        isErased: isErased(node),
        target: path.posix.join(path.posix.dirname(file), source.text),
      })
    }
    ts.forEachChild(node, visit)
  }
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest))
  return references
}

const getValueTargets = (file: string): string[] =>
  getReferences(file, readRepoFile(file))
    .filter((reference) => !reference.isErased)
    .map(({ target }) => target)

// A target outside the sources joins the closure unread: no floor can
// hold it, so the comparison names it.
const getEmittedClosure = (seed: readonly string[]): string[] => {
  const closure = new Set<string>()
  const pending = [...seed]
  for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
    if (closure.has(file)) {
      continue
    }
    closure.add(file)
    if (sources.includes(file)) {
      pending.push(...getValueTargets(file))
    }
  }
  return [...closure].toSorted(byName)
}

describe.concurrent('webview floor closure', () => {
  // A flat module the root barrel names, for its types or its values,
  // is published under its own subpath, where a page takes it whole.
  const seed = [
    ...new Set(
      getReferences(ROOT_BARREL, readRepoFile(ROOT_BARREL))
        .map(({ target }) => target)
        .filter((target) => FLAT_MODULE.test(target)),
    ),
  ]
  const closure = getEmittedClosure(seed)

  // Guards the guard: a reader that misses a way to name a module, or
  // takes an erased name for a value, would compare the floor to the
  // wrong closure.
  it('reads the modules of this repository a file names', () => {
    expect(getReferences('src/page/sample.ts', SAMPLE)).toStrictEqual([
      { isErased: false, target: 'src/page/side-effect.ts' },
      { isErased: false, target: 'src/page/default.ts' },
      { isErased: false, target: 'src/named.ts' },
      { isErased: false, target: 'src/page/inline-type.ts' },
      { isErased: true, target: 'src/page/erased.ts' },
      { isErased: false, target: 'src/page/re-export.ts' },
      { isErased: false, target: 'src/page/star.ts' },
      { isErased: true, target: 'src/page/erased-re-export.ts' },
      { isErased: true, target: 'src/page/erased-star.ts' },
      { isErased: false, target: 'src/page/dynamic.ts' },
      { isErased: false, target: 'src/page/#own' },
    ])
  })

  it('finds the flat re-exports', () => {
    expect(seed.length).toBeGreaterThan(3)
  })

  it('follows at least one value edge beyond the seed', () => {
    expect(closure.length).toBeGreaterThan(seed.length)
  })

  it('finds one floor', { timeout: 60_000 }, async () => {
    const floor = await getFloor()
    const rules = new Set(floor.values())

    expect(rules.size).toBe(1)
  })

  it(
    'floors exactly the browser-reachable closure',
    { timeout: 60_000 },
    async () => {
      const floor = await getFloor()

      expect(floor.keys().toArray().toSorted(byName)).toStrictEqual(closure)
    },
  )
})
