import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { GenericValidator } from 'convex/values'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import schema from './schema'

// Repository-wide backend rules, checked here instead of described in prose.

const convexDir = import.meta.dirname
const modules = readdirSync(convexDir)
  .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
  .map((file) => ({
    file,
    source: ts.createSourceFile(
      file,
      readFileSync(join(convexDir, file), 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    ),
  }))

const PUBLIC = new Set(['query', 'mutation', 'action'])
const INTERNAL = new Set([
  'internalQuery',
  'internalMutation',
  'internalAction',
])
const AUTH = new Set([
  'getUserIdentity',
  'requireAuthenticatedUser',
  'requireAuthenticatedHousehold',
  'requireHouseholdForAccount',
])

function registeredFunctions() {
  return modules.flatMap(({ file, source }) => {
    const locals = new Map<string, ts.Node>()
    for (const statement of source.statements) {
      if (ts.isFunctionDeclaration(statement) && statement.name)
        locals.set(statement.name.text, statement)
      if (ts.isVariableStatement(statement))
        for (const declaration of statement.declarationList.declarations)
          if (ts.isIdentifier(declaration.name) && declaration.initializer)
            locals.set(declaration.name.text, declaration.initializer)
    }
    // Follows calls into same-file helpers; imported helpers must be named
    // in AUTH or be called directly by the handler.
    const authenticates = (root: ts.Node) => {
      const seen = new Set<string>()
      const visit = (node: ts.Node): boolean => {
        if (ts.isIdentifier(node)) {
          if (AUTH.has(node.text)) return true
          const local = locals.get(node.text)
          if (local && !seen.has(node.text)) {
            seen.add(node.text)
            if (visit(local)) return true
          }
        }
        return ts.forEachChild(node, visit) ?? false
      }
      return visit(root)
    }
    return source.statements.flatMap((statement) => {
      if (
        !ts.isVariableStatement(statement) ||
        !statement.modifiers?.some(
          (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
        )
      )
        return []
      return statement.declarationList.declarations.flatMap((declaration) => {
        const call = declaration.initializer
        if (
          !call ||
          !ts.isCallExpression(call) ||
          !ts.isIdentifier(call.expression)
        )
          return []
        const kind = call.expression.text
        if (!PUBLIC.has(kind) && !INTERNAL.has(kind)) return []
        const definition = call.arguments[0]
        const properties =
          definition && ts.isObjectLiteralExpression(definition)
            ? definition.properties.flatMap((property) =>
                property.name && ts.isIdentifier(property.name)
                  ? [property.name.text]
                  : [],
              )
            : []
        return [
          {
            name: `${file.replace(/\.ts$/, '')}:${declaration.name.getText()}`,
            isPublic: PUBLIC.has(kind),
            properties,
            authenticates: () => authenticates(call),
          },
        ]
      })
    })
  })
}

describe('Convex functions', () => {
  const functions = registeredFunctions()

  it('finds the registered functions', () => {
    expect(functions.length).toBeGreaterThan(100)
  })

  it('authenticate every public query, mutation and action', () => {
    // A function meant for signed-out callers belongs on this list, with why.
    const signedOut = new Set<string>([])
    const missing = functions
      .filter((fn) => fn.isPublic && !signedOut.has(fn.name))
      .filter((fn) => !fn.authenticates())
      .map((fn) => fn.name)
    expect(
      missing,
      'Call requireAuthenticatedHousehold (household data) or requireAuthenticatedUser (account data) in the handler',
    ).toEqual([])
  })

  it('validate their arguments and results', () => {
    const missing = functions.flatMap((fn) =>
      ['args', 'returns']
        .filter((key) => !fn.properties.includes(key))
        .map((key) => `${fn.name} lacks ${key}`),
    )
    expect(missing).toEqual([])
  })
})

// The only tables outside a household: the account and its settings.
const ACCOUNT_TABLES = new Set([
  'users',
  'userPreferences',
  'privacyConsents',
  'seenHints',
  'mcpPreferences',
  'households',
  'mcpOperations',
])
// Lookups by an unguessable token or by the account itself; the caller checks
// household membership on the row it finds, or reads only its own activity.
const NON_HOUSEHOLD_INDEXES = new Set([
  'meals.by_ownerUserId_and_eatenOn',
  'widgetTokens.by_tokenHash',
  'widgetTokens.by_userId_and_householdId',
  'householdMembers.by_userId_and_householdId',
  'householdInvitations.by_tokenHash',
  // Account deletion removes an account's invitations across households.
  'householdInvitations.by_createdByUserId',
])
// Fields named like references that hold outside identifiers.
const EXTERNAL_IDS = new Set(['mcpOperations.connectionId'])

/** A document's fields; a union table has those of all its members. */
function fieldsOf(validator: GenericValidator): [string, GenericValidator][] {
  if (validator.kind === 'union') return validator.members.flatMap(fieldsOf)
  if (validator.kind === 'object') return Object.entries(validator.fields)
  return []
}

/** Search indexes have no public accessor, so read the defined ones. */
function searchIndexesOf(table: object) {
  const indexes: unknown = Reflect.get(table, 'searchIndexes')
  return Array.isArray(indexes)
    ? indexes.flatMap((index: unknown) =>
        typeof index === 'object' &&
        index !== null &&
        'indexDescriptor' in index &&
        'filterFields' in index &&
        Array.isArray(index.filterFields)
          ? [
              {
                indexDescriptor: String(index.indexDescriptor),
                filterFields: index.filterFields.map(String),
              },
            ]
          : [],
      )
    : []
}

const tables = Object.entries(schema.tables).map(([name, table]) => ({
  name,
  fields: fieldsOf(table.validator),
  indexes: table[' indexes'](),
  searchIndexes: searchIndexesOf(table),
}))

describe('Convex schema', () => {
  it('keeps every household table scoped by householdId', () => {
    const problems = tables
      .filter((table) => !ACCOUNT_TABLES.has(table.name))
      .flatMap((table) => [
        ...(table.fields.some(([field]) => field === 'householdId')
          ? []
          : [`${table.name} has no householdId`]),
        ...table.indexes
          .filter((index) => index.fields[0] !== 'householdId')
          .map((index) => `${table.name}.${index.indexDescriptor}`)
          .filter((index) => !NON_HOUSEHOLD_INDEXES.has(index))
          .map((index) => `${index} does not start with householdId`),
        ...table.searchIndexes
          .filter((index) => !index.filterFields.includes('householdId'))
          .map(
            (index) =>
              `${table.name}.${index.indexDescriptor} cannot filter by householdId`,
          ),
      ])
    expect(problems).toEqual([])
  })

  it('types every reference field as v.id', () => {
    const problems = tables.flatMap((table) =>
      table.fields
        .filter(([field]) => /Ids?$/.test(field))
        .filter(([field]) => !EXTERNAL_IDS.has(`${table.name}.${field}`))
        .filter(([, validator]) => {
          const inner =
            validator.kind === 'array' ? validator.element : validator
          return inner.kind !== 'id'
        })
        .map(([field]) => `${table.name}.${field}`),
    )
    expect(problems).toEqual([])
  })
})

describe('Hard deletes', () => {
  // History is evidence: archive referenced records instead of deleting them.
  // Raising a count here is a reviewed decision that the rows are safe to lose.
  const allowed: Record<string, number> = {
    'account.ts': 10, // deleting an account erases its own data
    'households.ts': 1,
    'mcpContext.ts': 1,
    'mcpFoodReuse.ts': 1, // meal templates are copies, never referenced
    // A newer goal change replaces goals dated after it (a day ahead at most).
    'nutrition.ts': 14,
    'weight.ts': 2, // privacy: a departed member's own weigh-ins
    'widgets.ts': 1,
  }
  it('stay where they were reviewed', () => {
    const counts = Object.fromEntries(
      modules
        .map(({ file, source }) => [
          file,
          source.text.match(/\.db\.delete\(/g)?.length ?? 0,
        ])
        .filter(([, count]) => count),
    )
    expect(counts).toEqual(allowed)
  })
})
