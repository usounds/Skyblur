// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ServiceWorkerRegister from '../ServiceWorkerRegister';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ServiceWorkerRegister', () => {
  it('unregisters existing registrations and registers /sw.js outside webdriver', async () => {
    const unregister = vi.fn().mockResolvedValue(true);
    const getRegistrations = vi.fn().mockResolvedValue([{ unregister }]);
    const register = vi.fn().mockResolvedValue({ scope: '/' });

    Object.defineProperty(navigator, 'webdriver', { configurable: true, value: false });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { getRegistrations, register },
    });

    render(<ServiceWorkerRegister />);

    await waitFor(() => {
      expect(getRegistrations).toHaveBeenCalledOnce();
      expect(unregister).toHaveBeenCalledOnce();
      expect(register).toHaveBeenCalledWith('/sw.js');
    });
  });
});
