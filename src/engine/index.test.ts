import { describe, expect, it, vi } from 'vitest';
import { loadPresetProfile } from '../pk';
import { createBrowserPkEngine } from './index';
import { runModelingRequest } from './inProcessPkEngine';

describe('createBrowserPkEngine without Worker', () => {
  it('fits in-process through the lazily loaded fallback', async () => {
    expect(typeof Worker).toBe('undefined');
    const request = { profile: loadPresetProfile('1comp-oral'), flipFlop: false };
    const onResult = vi.fn();

    createBrowserPkEngine().identifyModels(request, onResult);

    await vi.waitFor(() => expect(onResult).toHaveBeenCalledWith(runModelingRequest(request)));
  });
});
