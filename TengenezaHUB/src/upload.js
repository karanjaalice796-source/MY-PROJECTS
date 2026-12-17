const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, '..', 'uploads');
const PRIVATE_DIR = process.env.PRIVATE_DIR || path.join(__dirname, '..', 'private');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(PRIVATE_DIR, { recursive: true });

const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

const make = (dir) =>
  multer({
    storage: multer.diskStorage({
      destination: dir,
      filename: (req, file, cb) => cb(null, crypto.randomBytes(16).toString('hex') + EXT[file.mimetype])
    }),
    limits: { fileSize: 3 * 1024 * 1024, files: 2 },
    fileFilter: (req, file, cb) =>
      EXT[file.mimetype]
        ? cb(null, true)
        : cb(Object.assign(new Error('Only JPG, PNG or WEBP images are allowed'), { status: 400 }))
  });

module.exports = { publicUpload: make(UPLOAD_DIR), privateUpload: make(PRIVATE_DIR), UPLOAD_DIR, PRIVATE_DIR };
