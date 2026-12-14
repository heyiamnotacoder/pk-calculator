import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createMemoryStorageAdapter } from '../../storage/profileStorage';
import { THEME_STORAGE_KEY, ThemeProvider } from './ThemeProvider';

describe('ThemeProvider', () => {
  it('keeps a stored light choice over the dark default', () => {
    const storage = createMemoryStorageAdapter({ [THEME_STORAGE_KEY]: 'light' });

    render(
      <ThemeProvider storage={storage}>
        <span />
      </ThemeProvider>,
    );

    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
  });
});
