require('dotenv').config();
const { execSync } = require('child_process');

console.log('Compiling and watching JS with esbuild...');
try {
  execSync(`npx esbuild src/index.jsx --bundle --outfile=app.js --watch`, { stdio: 'inherit' });
} catch (err) {
  console.error('Esbuild dev watcher failed:', err.message);
  process.exit(1);
}
