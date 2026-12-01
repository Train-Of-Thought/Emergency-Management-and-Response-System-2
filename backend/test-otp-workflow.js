
/* ============================== OTP WORKFLOW TESTS ============================== */

require('dotenv').config();

const test = require('node:test');
const assert = require('node:assert/strict');

const otpService = require('./services/otpService');
const otpDeliveryService = require('./services/otpDeliveryService');
const pool = require('./config/db');

/* ============================== LOAD TEST WORKFLOW ============================== */

function loadWorkflow(t, options) {
    const createOTPMock = t.mock.method(
        otpService,
        'createOTP',
        options.createOTP
    );

    const deliverOTPMock = t.mock.method(
        otpDeliveryService,
        'deliverOTP',
        options.deliverOTP
    );

    let queryMock = null;

    if (options.query) {
        queryMock = t.mock.method(
            pool,
            'query',
            options.query
        );
    }

    const workflowPath = require.resolve(
        './services/otpWorkflowService'
    );

    delete require.cache[workflowPath];

    const workflow = require('./services/otpWorkflowService');

    t.after(() => {
        delete require.cache[workflowPath];
    });

    return {
        workflow,
        createOTPMock,
        deliverOTPMock,
        queryMock
    };
}

/* ============================== TEST 1: SUCCESSFUL OTP REQUEST ============================== */

test('Successfully creates and delivers an OTP', async (t) => {
    const { workflow, deliverOTPMock } = loadWorkflow(t, {
        createOTP: async () => ({
            success: true,
            verificationId: 101,
            otp: '012345',
            expiresAt: '2026-11-09T12:05:00Z'
        }),

        deliverOTP: async () => ({
            success: true,
            deliveryMode: 'development'
        })
    });

    const result = await workflow.requestOTP('0917 123 4567');

    assert.equal(result.success, true);
    assert.equal(result.verificationId, 101);

    assert.equal(
        deliverOTPMock.mock.calls[0].arguments[0],
        '+639171234567'
    );

    assert.equal(
        deliverOTPMock.mock.calls[0].arguments[1],
        '012345'
    );
});

/* ============================== TEST 2: INVALID MOBILE NUMBER ============================== */

test('Rejects an invalid mobile number', async (t) => {
    const { workflow, createOTPMock, deliverOTPMock } =
        loadWorkflow(t, {
            createOTP: async () => ({
                success: true
            }),

            deliverOTP: async () => ({
                success: true
            })
        });

    await assert.rejects(
        () => workflow.requestOTP('08171234567'),
        {
            message: 'A valid mobile number is required.'
        }
    );

    assert.equal(createOTPMock.mock.callCount(), 0);
    assert.equal(deliverOTPMock.mock.callCount(), 0);
});

/* ============================== TEST 3: OTP COOLDOWN ============================== */

test('Rejects OTP requests during the resend cooldown', async (t) => {
    const { workflow, deliverOTPMock } = loadWorkflow(t, {
        createOTP: async () => ({
            success: false,
            reason: 'OTP_COOLDOWN',
            retryAfterSeconds: 45
        }),

        deliverOTP: async () => ({
            success: true
        })
    });

    const result = await workflow.requestOTP('09171234567');

    assert.deepEqual(result, {
        success: false,
        reason: 'OTP_COOLDOWN',
        retryAfterSeconds: 45
    });

    assert.equal(deliverOTPMock.mock.callCount(), 0);
});

/* ============================== TEST 4: OTP RATE LIMIT ============================== */

test('Rejects OTP requests after reaching the rate limit', async (t) => {
    const { workflow, deliverOTPMock } = loadWorkflow(t, {
        createOTP: async () => ({
            success: false,
            reason: 'OTP_RATE_LIMITED'
        }),

        deliverOTP: async () => ({
            success: true
        })
    });

    const result = await workflow.requestOTP('09171234567');

    assert.deepEqual(result, {
        success: false,
        reason: 'OTP_RATE_LIMITED'
    });

    assert.equal(deliverOTPMock.mock.callCount(), 0);
});

/* ============================== TEST 5: DELIVERY FAILURE ============================== */

test('Invalidates the OTP when delivery fails', async (t) => {
    const { workflow, queryMock } = loadWorkflow(t, {
        createOTP: async () => ({
            success: true,
            verificationId: 102,
            otp: '654321',
            expiresAt: '2026-11-09T12:05:00Z'
        }),

        deliverOTP: async () => {
            throw new Error('Simulated delivery failure.');
        },

        query: async () => ({
            rowCount: 1
        })
    });

    await assert.rejects(
        () => workflow.requestOTP('09171234567'),
        {
            message: 'OTP delivery failed. Please request a new code.'
        }
    );

    assert.equal(queryMock.mock.callCount(), 1);

    assert.deepEqual(
        queryMock.mock.calls[0].arguments[1],
        [102]
    );
});

/* ============================== TEST 6: CLEANUP FAILURE ============================== */

test('Reports an error when OTP invalidation fails', async (t) => {
    const { workflow, queryMock } = loadWorkflow(t, {
        createOTP: async () => ({
            success: true,
            verificationId: 103,
            otp: '123456',
            expiresAt: '2026-11-09T12:05:00Z'
        }),

        deliverOTP: async () => {
            throw new Error('Simulated delivery failure.');
        },

        query: async () => ({
            rowCount: 0
        })
    });

    await assert.rejects(
        () => workflow.requestOTP('09171234567'),
        {
            message: 'OTP delivery failed, and the OTP record could not be invalidated.'
        }
    );

    assert.equal(queryMock.mock.callCount(), 1);
});
