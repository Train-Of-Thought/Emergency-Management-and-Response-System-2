
/* ============================== IMPORT DEPENDENCIES ============================== */

const multer = require('multer');
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

/* ============================== UPLOAD CONFIGURATION ============================== */

const MAX_FILE_SIZE = 5 * 1024 * 1024;

const STORAGE_DIRECTORY = path.join(
    __dirname,
    '..',
    'storage',
    'identity-documents'
);

/* ============================== ACCEPTED FILE TYPES ============================== */

const ACCEPTED_MIME_TYPES = [
    'image/jpeg',
    'image/png'
];

/* ============================== MULTER CONFIGURATION ============================== */

// Keep uploads in memory until their actual file signatures are checked.
// This prevents trusting the filename or MIME type supplied by the browser.

const storage = multer.memoryStorage();

const uploadIdentityDocument = multer({
    storage,

    limits: {
        fileSize: MAX_FILE_SIZE,
        files: 1
    },

    fileFilter: (req, file, callback) => {
        if (!ACCEPTED_MIME_TYPES.includes(file.mimetype)) {
            return callback(
                new Error('Only JPEG and PNG identity documents are accepted.')
            );
        }

        return callback(null, true);
    }
});

/* ============================== VERIFY FILE SIGNATURE ============================== */

function identifyImageType(buffer) {
    if (!Buffer.isBuffer(buffer)) {
        return null;
    }

    // JPEG signature
    if (
        buffer.length >= 3 &&
        buffer[0] === 0xFF &&
        buffer[1] === 0xD8 &&
        buffer[2] === 0xFF
    ) {
        return {
            extension: '.jpg',
            mimeType: 'image/jpeg'
        };
    }

    // PNG signature
    if (
        buffer.length >= 8 &&
        buffer.subarray(0, 8).equals(
            Buffer.from([
                0x89, 0x50, 0x4E, 0x47,
                0x0D, 0x0A, 0x1A, 0x0A
            ])
        )
    ) {
        return {
            extension: '.png',
            mimeType: 'image/png'
        };
    }

    return null;
}

/* ============================== STORE IDENTITY DOCUMENT ============================== */

async function storeIdentityDocument(file) {
    if (
        !file ||
        !Buffer.isBuffer(file.buffer) ||
        file.size <= 0 ||
        file.size > MAX_FILE_SIZE
    ) {
        throw new Error('A valid identity document is required.');
    }

    const imageType = identifyImageType(file.buffer);

    if (!imageType || imageType.mimeType !== file.mimetype) {
        throw new Error(
            'The uploaded file is not a valid JPEG or PNG image.'
        );
    }

    await fs.mkdir(STORAGE_DIRECTORY, {
        recursive: true,
        mode: 0o700
    });

    const filename =
        `${crypto.randomUUID()}${imageType.extension}`;

    const absolutePath = path.join(
        STORAGE_DIRECTORY,
        filename
    );

    await fs.writeFile(
        absolutePath,
        file.buffer,
        {
            flag: 'wx',
            mode: 0o600
        }
    );

    // Store a relative path in PostgreSQL rather than an absolute
    // machine-specific path.

    return path.posix.join(
        'storage',
        'identity-documents',
        filename
    );
}

/* ============================== REMOVE IDENTITY DOCUMENT ============================== */

async function removeIdentityDocument(relativePath) {
    if (
        typeof relativePath !== 'string' ||
        !relativePath.startsWith('storage/identity-documents/')
    ) {
        throw new Error('Invalid identity document path.');
    }

    const filename = path.basename(relativePath);

    if (
        filename !== relativePath.slice(
            'storage/identity-documents/'.length
        ) ||
        !/^[a-f0-9-]+\.(jpg|png)$/i.test(filename)
    ) {
        throw new Error('Invalid identity document filename.');
    }

    const absolutePath = path.join(
        STORAGE_DIRECTORY,
        filename
    );

    await fs.unlink(absolutePath);
}

/* ============================== EXPORT FUNCTIONS ============================== */

module.exports = {
    uploadIdentityDocument,
    storeIdentityDocument,
    removeIdentityDocument,
    MAX_FILE_SIZE
};
