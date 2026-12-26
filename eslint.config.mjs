import { defineConfig, globalIgnores } from 'eslint/config';
import expoConfig from 'eslint-config-expo/flat.js';
import { readdirSync } from 'node:fs';

const LIBRARY = 'expo-product-scanner';
const APP = 'example/src';

const appFolders = readdirSync(new URL(APP, import.meta.url)).filter((name) => name !== 'app');

const NO_ALIAS = { regex: '^@/', message: 'Only the app has aliases.' };
const NO_RELATIVE = { regex: '^\\.', message: 'Import from the folder, as in @/components.' };
const DEEP_IMPORT = { regex: '^@/[^/]+/', message: 'Import from the folder, as in @/components.' };
const INDEX = { regex: '(^|/)\\.\\.?/?$|/index$', message: 'Import from the file itself.' };

const ownAlias = (folder) => ({
  regex: `^@/${folder}$`,
  message: 'Inside its own folder, import the file by a relative path.',
});

/** Tests may take the helpers beside the tests of another folder, as no index exports those. */
const outOfFolder = (depth) => ({
  regex: `^(\\.\\./){${depth + 1}}(?!\\w+/__tests__/)`,
  message: 'Import from the folder, as in @/components.',
});

const restrictImports = (...patterns) => ({
  'no-restricted-imports': ['error', { patterns }],
});

/** How many folders a file lies below `folder` decides which relative paths leave it. */
const insideFolder = (folder, ...patterns) =>
  [0, 1, 2, 3, 4].map((depth) => ({
    files: [`${folder}/${'*/'.repeat(depth)}*.{ts,tsx}`],
    rules: restrictImports(INDEX, outOfFolder(depth), ...patterns),
  }));

const UNTYPED_CALL = {
  selector:
    'CallExpression[callee.name=/^(create|createContext|useCallback|useMemo|useReducer|useRef|useSharedValue|useState)$/]:not([typeArguments])',
  message: 'Write the type argument, as in useState<boolean>(false).',
};

const UNTYPED_MOCK = {
  selector:
    'CallExpression[callee.object.name="jest"][callee.property.name="fn"]:not([typeArguments])',
  message: 'Write the type arguments, as in jest.fn<void, [string]>().',
};

const INLINE_EXPORT = {
  selector: 'ExportNamedDeclaration[declaration]',
  message: 'Export it in the list at the end of the file.',
};

const EXPORT_ALL = {
  selector: 'ExportAllDeclaration',
  message: 'Name what you export.',
};

const DYNAMIC_IMPORT = {
  selector: 'ImportExpression',
  message: 'Import it at the top of the file.',
};

const FUNCTION_KEYWORD = {
  selector: 'FunctionDeclaration, TSDeclareFunction, :not(MethodDefinition) > FunctionExpression',
  message: 'Write an arrow function.',
};

const TYPE_LIST = {
  selector: 'ExportNamedDeclaration[exportKind="type"]',
  message: 'Write type before each name, as in export { a, type B }.',
};

const TEST_HELPER = {
  selector: 'ImportDeclaration[source.value=/__tests__/]',
  message: 'Only tests use what lies in __tests__.',
};

const MISPLACED_TEST = {
  selector: 'Program',
  message: 'Put it in a __tests__ folder.',
};

const NOT_AN_EXPORT = {
  selector: 'Program > :not(ExportNamedDeclaration[source])',
  message: 'An index file only re-exports.',
};

const SYNTAX = [
  UNTYPED_CALL,
  UNTYPED_MOCK,
  INLINE_EXPORT,
  EXPORT_ALL,
  DYNAMIC_IMPORT,
  FUNCTION_KEYWORD,
  TYPE_LIST,
];

const EARLY_USE = { functions: true, classes: false, variables: false };

const LOOSE_TYPE = { message: 'Write the shape, or start from unknown and narrow it.' };

const config = defineConfig([
  globalIgnores(['**/.expo/', '**/android/', '**/build/', '**/dist/', '**/ios/', 'rust/']),
  expoConfig,
  {
    linterOptions: { noInlineConfig: true },
    settings: {
      'import/resolver': {
        typescript: { project: ['tsconfig.json', 'example/tsconfig.json'] },
      },
    },
    rules: {
      'import/consistent-type-specifier-style': ['error', 'prefer-inline'],
      'import/exports-last': 'error',
      'import/first': 'error',
      'import/group-exports': 'error',
      'import/newline-after-import': 'error',
      'import/no-cycle': 'error',
      'import/no-useless-path-segments': 'error',
      'import/order': [
        'error',
        {
          groups: [['builtin', 'external'], 'internal', ['parent', 'sibling']],
          pathGroups: [
            { pattern: LIBRARY, group: 'internal', position: 'before' },
            { pattern: '@/**', group: 'internal' },
          ],
          pathGroupsExcludedImportTypes: [],
          'newlines-between': 'always',
          alphabetize: { order: 'asc', caseInsensitive: true },
          named: { enabled: true, types: 'types-last' },
        },
      ],
      'no-duplicate-imports': ['error', { includeExports: true }],
      'no-restricted-exports': [
        'error',
        {
          restrictDefaultExports: {
            direct: true,
            named: true,
            defaultFrom: true,
            namedFrom: true,
            namespaceFrom: true,
          },
        },
      ],
      'no-restricted-syntax': ['error', ...SYNTAX, TEST_HELPER],
      'no-use-before-define': ['error', EARLY_USE],
      'react/function-component-definition': [
        'error',
        { namedComponents: 'arrow-function', unnamedComponents: 'arrow-function' },
      ],
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/ban-ts-comment': [
        'error',
        { 'ts-expect-error': true, 'ts-ignore': true, 'ts-nocheck': true, 'ts-check': true },
      ],
      '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
      '@typescript-eslint/consistent-type-exports': [
        'error',
        { fixMixedExportsWithInlineTypeSpecifier: true },
      ],
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/explicit-function-return-type': 'error',
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/no-restricted-types': [
        'error',
        {
          types: {
            Function: LOOSE_TYPE,
            Object: LOOSE_TYPE,
            object: LOOSE_TYPE,
            '{}': LOOSE_TYPE,
            'Record<string, unknown>': LOOSE_TYPE,
          },
        },
      ],
      '@typescript-eslint/no-unsafe-argument': 'error',
      '@typescript-eslint/no-unsafe-assignment': 'error',
      '@typescript-eslint/no-unsafe-call': 'error',
      '@typescript-eslint/no-unsafe-member-access': 'error',
      '@typescript-eslint/no-unsafe-return': 'error',
      '@typescript-eslint/no-unsafe-type-assertion': 'error',
      '@typescript-eslint/no-use-before-define': ['error', { ...EARLY_USE, typedefs: false }],
      '@typescript-eslint/strict-boolean-expressions': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      'no-use-before-define': 'off',
    },
  },
  ...['src', 'mocks', 'plugin/src', 'example/plugins', 'example/__mocks__'].flatMap((folder) =>
    insideFolder(folder, NO_ALIAS),
  ),
  ...appFolders.flatMap((folder) =>
    insideFolder(`${APP}/${folder}`, DEEP_IMPORT, ownAlias(folder)),
  ),
  {
    files: [`${APP}/app/**/*.{ts,tsx}`],
    rules: restrictImports(NO_RELATIVE, DEEP_IMPORT),
  },
  {
    files: ['**/__tests__/**/*.{ts,tsx}'],
    rules: { 'no-restricted-syntax': ['error', ...SYNTAX] },
  },
  {
    files: ['**/*.test.{ts,tsx}'],
    ignores: ['**/__tests__/**'],
    rules: { 'no-restricted-syntax': ['error', MISPLACED_TEST] },
  },
  {
    files: ['**/index.ts'],
    rules: {
      'import/group-exports': 'off',
      'no-restricted-syntax': ['error', NOT_AN_EXPORT, TYPE_LIST],
    },
  },
  {
    files: [
      'example/plugins/*.ts',
      'example/src/app/**/*.tsx',
      'plugin/src/withProductScanner.ts',
      '**/*.config.{js,mjs,ts}',
    ],
    rules: {
      'no-restricted-exports': [
        'error',
        { restrictDefaultExports: { direct: true, defaultFrom: true, namespaceFrom: true } },
      ],
    },
  },
]);

export { config as default };
