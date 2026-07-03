require('dotenv').config();
const { execSync } = require('child_process');

const fs = require('fs');

if (!fs.existsSync('./public')) {
  fs.mkdirSync('./public');
}

console.log('Building CSS...');
execSync('npx tailwindcss -i ./src/style.css -o ./public/style.css --minify', { stdio: 'inherit' });

console.log('Building JS...');
execSync(`npx esbuild src/index.jsx --bundle --outfile=public/app.js --minify`, { stdio: 'inherit' });

console.log('Copying static assets...');
fs.copyFileSync('index.html', './public/index.html');

console.log('Build complete.');
