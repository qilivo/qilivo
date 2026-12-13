import { ZxcvbnFactory } from '@zxcvbn-ts/core';
import * as common from '@zxcvbn-ts/language-common';
import * as english from '@zxcvbn-ts/language-en';
import { serve } from './text-worker-utils';
const estimator = new ZxcvbnFactory({translations:english.translations, graphs:common.adjacencyGraphs, dictionary:{...common.dictionary,...english.dictionary}});
serve((_, values) => {
  if (!values.input || values.input.length > 128) throw new Error('Enter a password of 1 to 128 characters.');
  const result = estimator.check(values.input);
  const label = ['Very guessable','Guessable','Somewhat guessable','Less guessable','Harder to guess'][result.score];
  return ['Score: ' + result.score + ' / 4 — ' + label, result.feedback.warning, ...result.feedback.suggestions].filter(Boolean).join('\n');
});
