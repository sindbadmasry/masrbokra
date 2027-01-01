// معالجة صور السكانر خارج الواجهة حتى لا تتجمد الشاشة
import { detectPaper, flatten, applyFilter } from './scanimage.js';
self.onmessage = ({ data: { id, job, img, quad, opts, mode } }) => {
  try {
    const r = job === 'detect' ? detectPaper(img, opts) : applyFilter(flatten(img, quad, opts), mode);
    self.postMessage({ id, r }, job === 'detect' ? [] : [r.data.buffer]);
  } catch (e) { self.postMessage({ id, error: e.message }); }
};
