/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  testMatch: ['**/__tests__/**/*.spec.ts', '**/__tests__/**/*.spec.tsx'],
  moduleFileExtensions: ['ts', 'tsx', 'js'],
  // Allow absolute imports based on tsconfig baseUrl (src)
  moduleDirectories: ['node_modules', '<rootDir>/src'],
  clearMocks: true,
  // @taquito/utils loads these, and they are only published as ES modules
  transform: {
    '^.+\\.tsx?$': ['ts-jest', { tsconfig: 'tsconfig.test.json' }],
    '[/\\\\]node_modules[/\\\\]@(noble|scure)[/\\\\].+\\.js$': [
      'ts-jest',
      { tsconfig: { allowJs: true, module: 'commonjs', target: 'es2020' }, diagnostics: false }
    ]
  },
  transformIgnorePatterns: ['[/\\\\]node_modules[/\\\\](?!@(noble|scure)[/\\\\])'],
  testEnvironmentOptions: {}
}
