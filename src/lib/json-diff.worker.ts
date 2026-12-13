import { compareInputs } from './json-diff';

self.onmessage = (event: MessageEvent<{ id: number; inputs: [string, string] }>) => {
  const { id, inputs } = event.data;
  self.postMessage({ id, result: compareInputs(inputs) });
};
