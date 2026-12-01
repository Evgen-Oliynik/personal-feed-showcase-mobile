import { jest } from '@jest/globals';

// AsyncStorage's official in-memory mock: the native module does not exist under Jest.
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
