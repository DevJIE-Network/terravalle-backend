const assert = require('node:assert/strict');
const { test } = require('node:test');
const { registerSchema } = require('../src/schemas/auth.schema');
const { updateProfileSchema } = require('../src/schemas/user.schema');
const {
  saveLocationSchema,
  createNearbyPlaceSchema,
} = require('../src/schemas/property-location.schema');

const messageFor = (result, field) =>
  result.error?.issues.find((issue) => issue.path.join('.') === field)?.message;
const issuesFor = (result, field) =>
  (result.error?.issues ?? []).filter((issue) => issue.path.join('.') === field);

const REGISTER = { name: 'María José Ruiz', email: 'maria@correo.com', password: 'Terra2026' };

// ---------------------------------------------------------------- Nombre de persona

test('nombre: acepta acentos, ñ, apóstrofo, punto y guion, y junta espacios dobles', () => {
  for (const name of ['María José', "Joel O'Neil", 'Ma. Ruiz-Peña', 'Ñoño Íñiguez']) {
    const result = registerSchema.safeParse({ ...REGISTER, name });
    assert.equal(result.success, true, name);
  }
  assert.equal(registerSchema.parse({ ...REGISTER, name: '  Isai   Axel  ' }).name, 'Isai Axel');
});

test('nombre: rechaza números y símbolos con un solo mensaje claro', () => {
  for (const name of ['Juan123', '12345', 'Eduardo_99', 'Ana@', '¡Hola!', '-Juan']) {
    const result = registerSchema.safeParse({ ...REGISTER, name });
    assert.equal(result.success, false, name);
    assert.equal(issuesFor(result, 'name').length, 1, name);
    assert.match(messageFor(result, 'name'), /solo puede tener letras/);
  }
  assert.match(messageFor(registerSchema.safeParse({ ...REGISTER, name: 'A' }), 'name'), /al menos 2/);
});

test('nombre: el perfil usa la misma regla', () => {
  assert.equal(updateProfileSchema.safeParse({ name: 'Joel Álvarez' }).success, true);
  assert.equal(updateProfileSchema.safeParse({ name: 'Joel 2' }).success, false);
});

// ---------------------------------------------------------------- Contraseña

test('contraseña: exige al menos una letra y un número', () => {
  for (const password of ['abcdefgh', '12345678', '********']) {
    const result = registerSchema.safeParse({ ...REGISTER, password });
    assert.equal(messageFor(result, 'password'), 'La contraseña debe incluir al menos una letra y un número.');
  }
  assert.match(messageFor(registerSchema.safeParse({ ...REGISTER, password: 'a1' }), 'password'), /8 caracteres/);
  assert.equal(registerSchema.safeParse({ ...REGISTER, password: 'ñandú2026' }).success, true);
});

// ---------------------------------------------------------------- Ubicación

const LOCATION = { municipality: 'Tula de Allende', state: 'Hidalgo' };

test('ubicación: código postal de exactamente 5 dígitos', () => {
  assert.equal(saveLocationSchema.safeParse({ ...LOCATION, postalCode: '42800' }).success, true);
  for (const postalCode of ['4280', '428000', '42a00', 'CP 42800']) {
    const result = saveLocationSchema.safeParse({ ...LOCATION, postalCode });
    assert.equal(messageFor(result, 'postalCode'), 'El código postal debe tener exactamente 5 dígitos.', postalCode);
  }
});

test('ubicación: municipio y estado sin números', () => {
  let result = saveLocationSchema.safeParse({ ...LOCATION, municipality: 'Tula 2' });
  assert.match(messageFor(result, 'municipality'), /sin números/);
  result = saveLocationSchema.safeParse({ ...LOCATION, state: '123' });
  assert.match(messageFor(result, 'state'), /sin números/);
  assert.equal(
    saveLocationSchema.safeParse({ municipality: 'San Juan del Río', state: 'Querétaro' }).success,
    true,
  );
});

test('ubicación: calle y colonia aceptan números de dirección pero necesitan letras', () => {
  const ok = saveLocationSchema.safeParse({
    ...LOCATION,
    street: 'Av. 5 de Mayo #12',
    neighborhood: 'Sección 2',
  });
  assert.equal(ok.success, true);
  assert.match(messageFor(saveLocationSchema.safeParse({ ...LOCATION, street: '12345' }), 'street'), /letras/);
  assert.match(
    messageFor(saveLocationSchema.safeParse({ ...LOCATION, neighborhood: 'Centro <b>' }), 'neighborhood'),
    /no permitidos/,
  );
});

test('ubicación: número exterior con número o «S/N»; el interior puede ser letra', () => {
  for (const exteriorNumber of ['245', '12-B', 'S/N', 'sn']) {
    assert.equal(saveLocationSchema.safeParse({ ...LOCATION, exteriorNumber }).success, true, exteriorNumber);
  }
  assert.match(
    messageFor(saveLocationSchema.safeParse({ ...LOCATION, exteriorNumber: 'Casa' }), 'exteriorNumber'),
    /debe incluir un número/,
  );
  assert.match(
    messageFor(saveLocationSchema.safeParse({ ...LOCATION, exteriorNumber: '12#' }), 'exteriorNumber'),
    /solo puede tener/,
  );
  assert.equal(saveLocationSchema.safeParse({ ...LOCATION, interiorNumber: 'Depto A' }).success, true);
});

test('ubicación: los campos vacíos siguen siendo opcionales', () => {
  const result = saveLocationSchema.safeParse({ ...LOCATION, street: '', postalCode: '  ', exteriorNumber: '' });
  assert.equal(result.success, true);
  assert.equal(result.data.postalCode, undefined);
});

// ---------------------------------------------------------------- Lugares cercanos

test('lugar cercano: el nombre necesita letras y no admite código', () => {
  const base = { categoryId: 1, approximateDistanceM: 300 };
  assert.equal(createNearbyPlaceSchema.safeParse({ ...base, name: 'OXXO 24/7' }).success, true);
  assert.match(messageFor(createNearbyPlaceSchema.safeParse({ ...base, name: '12345' }), 'name'), /letras/);
  assert.match(
    messageFor(createNearbyPlaceSchema.safeParse({ ...base, name: '<script>' }), 'name'),
    /no permitidos/,
  );
});
