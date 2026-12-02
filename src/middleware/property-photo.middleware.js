const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const uploadDirectory = path.join(
  process.cwd(),
  'uploads',
  'properties',
);

fs.mkdirSync(uploadDirectory, {
  recursive: true,
});

const ALLOWED_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
];

const storage = multer.diskStorage({
  destination: (_req, _file, callback) => {
    callback(null, uploadDirectory);
  },

  filename: (_req, file, callback) => {
    const extension = path
      .extname(file.originalname)
      .toLowerCase();

    const uniqueName =
      `${Date.now()}-${crypto.randomUUID()}${extension}`;

    callback(null, uniqueName);
  },
});

const MAX_FILE_SIZE_MB = 5;
const MAX_FILES = 10;

/** Error de validación de una foto: se responde 400 con este mensaje. */
class PhotoUploadError extends Error {}

function fileFilter(_req, file, callback) {
  if (!ALLOWED_TYPES.includes(file.mimetype)) {
    const isHeic = /hei[cf]/i.test(file.mimetype) || /\.hei[cf]$/i.test(file.originalname);
    return callback(
      new PhotoUploadError(
        isHeic
          ? `La foto «${file.originalname}» está en formato HEIC (iPhone). Conviértela a JPG o en el iPhone elige Ajustes > Cámara > Formatos > Más compatible.`
          : `La foto «${file.originalname}» no es una imagen JPG, PNG o WebP.`,
      ),
    );
  }

  return callback(null, true);
}

const uploadPropertyPhotos = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: MAX_FILE_SIZE_MB * 1024 * 1024,
    files: MAX_FILES,
  },
});

/** Mensajes claros para los límites de multer. */
function multerMessage(error) {
  switch (error.code) {
    case 'LIMIT_FILE_SIZE':
      return `Una de las fotos pesa más de ${MAX_FILE_SIZE_MB} MB. Reduce su tamaño e inténtalo de nuevo.`;
    case 'LIMIT_FILE_COUNT':
    case 'LIMIT_UNEXPECTED_FILE':
      return error.field && error.field !== 'photos'
        ? 'Las fotos deben enviarse en el campo «photos».'
        : `Puedes subir como máximo ${MAX_FILES} fotos a la vez.`;
    default:
      return 'No se pudieron recibir las fotos. Inténtalo de nuevo.';
  }
}

/**
 * Recibe hasta 10 fotos en el campo «photos». Si alguna no cumple (tipo o tamaño),
 * responde 400 con un mensaje que dice qué foto y por qué, en lugar de un error 500.
 */
function receivePropertyPhotos(req, res, next) {
  uploadPropertyPhotos.array('photos', MAX_FILES)(req, res, (error) => {
    if (!error) return next();
    if (error instanceof PhotoUploadError) {
      return res.status(400).json({ message: error.message, errors: [{ field: 'photos', message: error.message }] });
    }
    if (error instanceof multer.MulterError) {
      const message = multerMessage(error);
      return res.status(400).json({ message, errors: [{ field: 'photos', message }] });
    }
    return next(error);
  });
}

module.exports = {
  uploadPropertyPhotos,
  receivePropertyPhotos,
  MAX_FILE_SIZE_MB,
  MAX_FILES,
};