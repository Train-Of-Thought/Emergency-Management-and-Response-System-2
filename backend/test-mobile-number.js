
const {
    normalizeMobileNumber
} = require('./util/mobileNumber');

const testCases = [
    ['09171234567', '+639171234567'],
    ['+639171234567', '+639171234567'],
    ['0917 123 4567', '+639171234567'],
    ['639171234567', null],
    ['08171234567', null],
    ['0917123456', null],
    ['', null],
    [null, null]
];

let passed = 0;

for (const [input, expected] of testCases) {
    const actual = normalizeMobileNumber(input);
    const success = actual === expected;

    console.log(
        `${success ? 'PASS' : 'FAIL'} | Input: ${input} | Expected: ${expected} | Actual: ${actual}`
    );

    if (success) {
        passed++;
    }
}

console.log('\nRESULT:', `${passed}/${testCases.length} TESTS PASSED`);
