import '@testing-library/jest-dom';
import { cleanup } from './testUtils';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  cleanup();
});
