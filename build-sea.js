// Bundles the whole app (server + local modules + npm deps) into a single
// file and then builds the Node SEA .exe from it. Usage: node build-sea.js
const { execSync } = require('child_process');

// 1. Bundle with esbuild's JS API (no shell-quoting headaches).
//    Node builtins stay external; express/nodemailer/node-cron/bcryptjs/
//    cookie-parser get inlined. __dirname still resolves to the exe's dir,
//    so db.js/server.js use their own APP_ROOT detection for the data.db /
//    public paths at runtime.
const esbuild = require('esbuild');

(async () => {
  await esbuild.build({
    entryPoints: ['server.js'],
    bundle: true,
    platform: 'node',
    mainFields: ['main'],
    external: ['node:*'],
    outfile: 'sea-bundle.js',
  });
  console.log('1. sea-bundle.js written');

  // 2. Build the SEA .exe (Node 26 single-step flag reads sea-config.json).
  execSync('node --build-sea=sea-config.json', { stdio: 'inherit' });
  console.log('2. TorqueToolManager.exe built');
})();
