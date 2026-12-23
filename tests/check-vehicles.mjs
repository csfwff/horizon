import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
try {
  await vite.ssrLoadModule('/tests/vehicles.ts');
} finally {
  await vite.close();
}


