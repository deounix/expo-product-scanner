// Jest cannot load the package: it needs expo-asset, which npm puts where only Metro finds it.
const openDatabaseAsync = jest.fn<undefined, []>();

export { openDatabaseAsync };
