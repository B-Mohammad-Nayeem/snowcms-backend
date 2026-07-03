const http = require('http');

const data = JSON.stringify({
  url: 'https://dev12345.service-now.com',
  username: 'admin',
  password: 'password',
  targetType: 'full',
  preferences: {}
});

const options = {
  hostname: 'localhost',
  port: 3000,
  path: '/api/analysis/conflicts',
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': data.length
  }
};

const req = http.request(options, res => {
  let body = '';
  res.on('data', d => body += d);
  res.on('end', () => {
    console.log('Status:', res.statusCode);
    if (body.length > 500) {
       console.log('Response:', body.substring(0, 500) + '...');
    } else {
       console.log('Response:', body);
    }
  });
});

req.on('error', error => {
  console.error(error);
});

req.write(data);
req.end();
