const { z } = require('zod');

/*
 * Reglas de texto compartidas por los esquemas: qué caracteres acepta cada tipo de campo.
 * Cada campo reporta solo su primer problema, con un mensaje que explica qué se permite.
 */

const LETTER = /\p{L}/u;
const DIGIT = /\d/;
const countLetters = (value) => (value.match(/\p{L}/gu) ?? []).length;
const collapseSpaces = (value) => value.replace(/\s+/g, ' ').trim();

// Letras (con acentos y ñ), espacios, apóstrofo, punto y guion: «María José», «O'Neil», «Ma. Ruiz-Peña».
const PERSON_NAME = /^\p{L}[\p{L}\p{M} '’.-]*$/u;
// Municipio, estado o país: letras, espacios y puntuación básica, sin números.
const PLACE_NAME = /^\p{L}[\p{L}\p{M} '’.,()-]*$/u;
// Calle o colonia: también admiten números y símbolos de dirección («Sección 2», «Av. 5 de Mayo #12»).
const ADDRESS_TEXT = /^[\p{L}\p{M}\d '’.,#°º/()-]+$/u;
// Número exterior o interior: «245», «12-B», «Depto 3», «S/N».
const HOUSE_NUMBER = /^(?:s\/?n|[\p{L}\d]+(?:[ -][\p{L}\d]+)*)$/iu;
const NO_NUMBER = /^s\/?n$/i;
const POSTAL_CODE = /^\d{5}$/;
// Nombres libres (lugares cercanos, dirección completa): sin caracteres de código.
const FORBIDDEN_MARKUP = /[<>{}[\]\\^`|~]/;

/**
 * Texto con reglas en orden: limpia espacios y reporta solo la primera que no se cumple.
 * @param {Array<[(value: string) => boolean, string]>} checks
 */
function textRule(checks, { collapse = true } = {}) {
  return z
    .string()
    .transform((value) => (collapse ? collapseSpaces(value) : value.trim()))
    .superRefine((value, ctx) => {
      const failed = checks.find(([isValid]) => !isValid(value));
      if (failed) ctx.addIssue({ code: 'custom', message: failed[1] });
    });
}

function personName({ max = 100 } = {}) {
  return textRule([
    [(v) => v.length >= 2, 'El nombre debe tener al menos 2 caracteres.'],
    [(v) => v.length <= max, `El nombre no puede superar los ${max} caracteres.`],
    [
      (v) => PERSON_NAME.test(v),
      'El nombre solo puede tener letras, espacios, apóstrofo, punto y guion (sin números ni símbolos).',
    ],
    [(v) => countLetters(v) >= 2, 'El nombre debe tener al menos 2 letras.'],
  ]);
}

const PASSWORD_LETTER_NUMBER = 'La contraseña debe incluir al menos una letra y un número.';

function passwordWithLetterAndNumber() {
  return z.string().superRefine((password, ctx) => {
    const checks = [
      [password.length >= 8, 'La contraseña debe tener al menos 8 caracteres.'],
      [
        Buffer.byteLength(password, 'utf8') <= 72,
        'La contraseña no puede superar los 72 bytes en UTF-8.',
      ],
      [LETTER.test(password) && DIGIT.test(password), PASSWORD_LETTER_NUMBER],
    ];
    const failed = checks.find(([ok]) => !ok);
    if (failed) ctx.addIssue({ code: 'custom', message: failed[1] });
  });
}

function placeName(label, max) {
  return textRule([
    [(v) => v.length <= max, `${label} no puede superar los ${max} caracteres.`],
    [(v) => PLACE_NAME.test(v), `${label} solo puede tener letras, espacios y puntuación (sin números).`],
    [(v) => countLetters(v) >= 2, `${label} debe tener al menos 2 letras.`],
  ]);
}

function addressText(label, max) {
  return textRule([
    [(v) => v.length <= max, `${label} no puede superar los ${max} caracteres.`],
    [(v) => ADDRESS_TEXT.test(v), `${label} tiene caracteres no permitidos.`],
    [(v) => LETTER.test(v), `${label} debe incluir letras.`],
  ]);
}

function houseNumber(label, { requireDigit }) {
  return textRule([
    [(v) => v.length <= 20, `${label} no puede superar los 20 caracteres.`],
    [(v) => HOUSE_NUMBER.test(v), `${label} solo puede tener números, letras y guion, o «S/N».`],
    [
      (v) => !requireDigit || DIGIT.test(v) || NO_NUMBER.test(v),
      `${label} debe incluir un número, o escribe «S/N».`,
    ],
  ]);
}

function postalCode() {
  return textRule([[(v) => POSTAL_CODE.test(v), 'El código postal debe tener exactamente 5 dígitos.']]);
}

function freeName(label, { min = 2, max }) {
  return textRule([
    [(v) => v.length >= min, `${label} es obligatorio.`],
    [(v) => v.length <= max, `${label} no puede superar los ${max} caracteres.`],
    [(v) => LETTER.test(v), `${label} debe incluir letras.`],
    [(v) => !FORBIDDEN_MARKUP.test(v), `${label} tiene caracteres no permitidos.`],
  ]);
}

module.exports = {
  PASSWORD_LETTER_NUMBER,
  addressText,
  freeName,
  houseNumber,
  passwordWithLetterAndNumber,
  personName,
  placeName,
  postalCode,
};
