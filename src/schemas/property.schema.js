const { z } = require('zod');

/**
 * Alta de una propiedad (borrador). Las reglas son las mismas que en la edición
 * (property-management.schema.js) y cada error dice qué campo corregir y cómo.
 */

const LIMITS = {
  titleMin: 3,
  titleMax: 150,
  descriptionMin: 20,
  descriptionMax: 3000,
  // publication_price es NUMERIC(14,2).
  priceMax: 999_999_999_999,
};

const FIELDS = ['title', 'propertyTypeId', 'description', 'publicationPrice'];

const isAbsent = (value) =>
  value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

function toNumber(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return value.trim() === '' ? Number.NaN : Number(value.trim());
  return Number.NaN;
}

const hasMoreThanTwoDecimals = (n) => Math.abs(n * 100 - Math.round(n * 100)) > 1e-6;
const hasLetters = (text) => /\p{L}/u.test(text);

/** Reglas del título; también las usa la edición. Devuelve el mensaje o null. */
function titleError(value) {
  if (typeof value !== 'string') return 'El título es obligatorio.';
  const title = value.trim();
  if (title === '') return 'El título es obligatorio.';
  if (title.length < LIMITS.titleMin) {
    return `El título debe tener al menos ${LIMITS.titleMin} caracteres.`;
  }
  if (title.length > LIMITS.titleMax) {
    return `El título no puede superar los ${LIMITS.titleMax} caracteres.`;
  }
  if (!hasLetters(title)) {
    return 'El título debe describir la propiedad con palabras, no solo números o símbolos.';
  }
  return null;
}

/** Reglas de la descripción (opcional). Devuelve el mensaje o null. */
function descriptionError(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') return 'La descripción debe ser texto.';
  const description = value.trim();
  if (description === '') return null;
  if (description.length < LIMITS.descriptionMin) {
    return `Escribe al menos ${LIMITS.descriptionMin} caracteres en la descripción o déjala vacía.`;
  }
  if (description.length > LIMITS.descriptionMax) {
    return `La descripción no puede superar los ${LIMITS.descriptionMax} caracteres.`;
  }
  return null;
}

/** Reglas del precio (opcional). Devuelve el mensaje o null. */
function priceError(value) {
  if (isAbsent(value)) return null;
  const price = toNumber(value);
  if (!Number.isFinite(price)) return 'El precio debe ser un número, sin letras.';
  if (price < 0) return 'El precio no puede ser negativo.';
  if (price === 0) return 'El precio debe ser mayor a 0. Déjalo vacío si aún no lo defines.';
  if (price > LIMITS.priceMax) {
    return `El precio no puede superar $${LIMITS.priceMax.toLocaleString('en-US')}.`;
  }
  if (hasMoreThanTwoDecimals(price)) return 'El precio admite como máximo dos decimales.';
  return null;
}

function validateCreate(data, ctx) {
  const add = (field, message) => ctx.addIssue({ code: 'custom', path: [field], message });

  const title = titleError(data.title);
  if (title) add('title', title);

  if (isAbsent(data.propertyTypeId)) {
    add('propertyTypeId', 'Selecciona un tipo de propiedad.');
  } else {
    const typeId = toNumber(data.propertyTypeId);
    if (!Number.isInteger(typeId) || typeId <= 0) {
      add('propertyTypeId', 'El tipo de propiedad seleccionado no es válido.');
    }
  }

  const description = descriptionError(data.description);
  if (description) add('description', description);

  const price = priceError(data.publicationPrice);
  if (price) add('publicationPrice', price);
}

const anyValue = z.unknown().optional();

/** Mensaje en español para campos que no se pueden enviar al crear. */
function unknownFieldsMessage(issue) {
  if (issue.code === 'unrecognized_keys') {
    return `Campos no permitidos: ${issue.keys.join(', ')}.`;
  }
  return undefined;
}

const createPropertySchema = z
  .object(Object.fromEntries(FIELDS.map((field) => [field, anyValue])), {
    error: unknownFieldsMessage,
  })
  .strict()
  .superRefine(validateCreate)
  .transform((data) => ({
    title: data.title.trim(),
    propertyTypeId: toNumber(data.propertyTypeId),
    description: typeof data.description === 'string' ? data.description.trim() : '',
    publicationPrice: isAbsent(data.publicationPrice)
      ? undefined
      : toNumber(data.publicationPrice),
  }));

module.exports = {
  createPropertySchema,
  titleError,
  descriptionError,
  priceError,
  PROPERTY_LIMITS: LIMITS,
};
