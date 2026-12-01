import { jest } from '@jest/globals';

// AsyncStorage's official in-memory mock: the native module does not exist under Jest.
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// NetInfo's official mock: connected, and `addEventListener` is a `jest.fn` tests can read
// the listener from.
jest.mock('@react-native-community/netinfo', () =>
  require('@react-native-community/netinfo/jest/netinfo-mock'),
);
