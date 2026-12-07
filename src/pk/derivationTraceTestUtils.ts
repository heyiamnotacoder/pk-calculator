import katex from 'katex';
import { expect } from 'vitest';
import { type DerivationStep, type DerivationTrace } from './index';

export function assertAllLatexStrictlyValid(trace: DerivationTrace): void {
  expect(trace.sections.length).toBeGreaterThan(0);
  for (const section of trace.sections) {
    expect(section.steps.length).toBeGreaterThan(0);
    for (const step of section.steps) {
      expect(() =>
        katex.renderToString(step.symbolicLatex, {
          displayMode: true,
          throwOnError: true,
          strict: 'error',
        }),
      ).not.toThrow();
      expect(() =>
        katex.renderToString(step.substitutedLatex, {
          displayMode: true,
          throwOnError: true,
          strict: 'error',
        }),
      ).not.toThrow();
      for (const item of step.intermediates) {
        if (item.symbolLatex) {
          expect(() =>
            katex.renderToString(item.symbolLatex!, {
              displayMode: false,
              throwOnError: true,
              strict: 'error',
            }),
          ).not.toThrow();
        }
      }
    }
  }
}

export function findStep(trace: DerivationTrace, id: string): DerivationStep {
  for (const section of trace.sections) {
    const match = section.steps.find((s) => s.id === id);
    if (match) {
      return match;
    }
  }
  throw new Error(`Derivation step "${id}" not found.`);
}
