/* ============================== GUEST SOS CORS HEADER TEST ============================== */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const source = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
assert(source.includes("'X-SOS-Access-Token'"), 'CORS must allow the private guest SOS tracking access-token header.');
console.log('PASS | CORS allows X-SOS-Access-Token for secure guest tracking requests');
console.log('RESULT: 1/1 guest SOS CORS tests passed');
