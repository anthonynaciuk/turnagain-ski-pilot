import { solve } from './route.js';
self.onmessage = ({ data }) => {
  try { self.postMessage({ id: data.id, result: solve(data) }); }
  catch (e) { self.postMessage({ id: data.id, error: e.message }); }
};
