import handler from '../server/vercel-handler.js';

export default function api(req, res) {
  const url = new URL(req.url, `https://${req.headers.host || 'localhost'}`);
  const route = url.searchParams.get('__erp_path');
  if (route) {
    url.searchParams.delete('__erp_path');
    req.url = route + (url.search ? url.search : '');
  }
  return handler(req, res);
}
