process.env.JWT_SECRET = 'terravalle-validation-test-secret-2026-32ch';
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const jwt = require('jsonwebtoken');
const propertyRepository = require('../src/repositories/property.repository');
const userRepository = require('../src/repositories/user.repository');
const { createPropertySchema } = require('../src/schemas/property.schema');
const { updatePropertySchema } = require('../src/schemas/property-management.schema');
const { app } = require('../src/server');

const fieldErrors = (result) =>
  Object.fromEntries(result.error.issues.map((issue) => [issue.path.join('.'), issue.message]));

// ---------------------------------------------------------------- Alta: reglas por campo

test('alta: datos válidos se normalizan (texto recortado, número convertido)', () => {
  const result = createPropertySchema.safeParse({
    title: '  Casa Moderna  ',
    propertyTypeId: '2',
    description: '  Casa de tres niveles con cuatro recámaras.  ',
    publicationPrice: '4500000.50',
  });
  assert.equal(result.success, true);
  assert.deepEqual(result.data, {
    title: 'Casa Moderna',
    propertyTypeId: 2,
    description: 'Casa de tres niveles con cuatro recámaras.',
    publicationPrice: 4500000.5,
  });
});

test('alta: sin precio ni descripción es válido', () => {
  const result = createPropertySchema.safeParse({ title: 'Terreno', propertyTypeId: 1 });
  assert.equal(result.success, true);
  assert.equal(result.data.publicationPrice, undefined);
  assert.equal(result.data.description, '');
});

test('alta: cada campo inválido tiene su propio mensaje en español', () => {
  const result = createPropertySchema.safeParse({
    title: '12345',
    propertyTypeId: '',
    description: 'Muy corta',
    publicationPrice: '4,500,000',
  });
  assert.equal(result.success, false);
  assert.deepEqual(fieldErrors(result), {
    title: 'El título debe describir la propiedad con palabras, no solo números o símbolos.',
    propertyTypeId: 'Selecciona un tipo de propiedad.',
    description: 'Escribe al menos 20 caracteres en la descripción o déjala vacía.',
    publicationPrice: 'El precio debe ser un número, sin letras.',
  });
});

test('alta: límites del precio', () => {
  const price = (value) =>
    fieldErrors(createPropertySchema.safeParse({ title: 'Casa', propertyTypeId: 2, publicationPrice: value }))
      .publicationPrice;
  assert.equal(price(0), 'El precio debe ser mayor a 0. Déjalo vacío si aún no lo defines.');
  assert.equal(price(-1), 'El precio no puede ser negativo.');
  assert.equal(price(1_000_000_000_000), 'El precio no puede superar $999,999,999,999.');
  assert.equal(price(10.123), 'El precio admite como máximo dos decimales.');
});

test('alta: título obligatorio, longitud y campos no permitidos', () => {
  assert.equal(fieldErrors(createPropertySchema.safeParse({ propertyTypeId: 2 })).title, 'El título es obligatorio.');
  assert.equal(
    fieldErrors(createPropertySchema.safeParse({ title: 'Ca', propertyTypeId: 2 })).title,
    'El título debe tener al menos 3 caracteres.',
  );
  const extra = createPropertySchema.safeParse({ title: 'Casa', propertyTypeId: 2, status: 'active' });
  assert.equal(extra.success, false);
  assert.match(extra.error.issues[0].message, /Campos no permitidos: status/);
});

test('edición: usa las mismas reglas de título, descripción y precio', () => {
  const result = updatePropertySchema.safeParse({ title: '$$$', description: 'corta', publicationPrice: 0 });
  assert.deepEqual(fieldErrors(result), {
    title: 'El título debe describir la propiedad con palabras, no solo números o símbolos.',
    description: 'Escribe al menos 20 caracteres en la descripción o déjala vacía.',
    publicationPrice: 'El precio debe ser mayor a 0. Déjalo vacío si aún no lo defines.',
  });
  // null quita el precio y la descripción vacía la borra.
  assert.equal(updatePropertySchema.safeParse({ publicationPrice: null, description: '' }).success, true);
});

// ---------------------------------------------------------------- HTTP: alta y fotos

let baseUrl;
let server;

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  if (!server) return;
  server.closeAllConnections();
  return new Promise((resolve) => server.close(resolve));
});

function auth(t) {
  t.mock.method(userRepository, 'findById', async (id) => ({ id: String(id), isActive: true }));
  const token = jwt.sign({ sub: '5', email: 'v@test.dev' }, process.env.JWT_SECRET, { expiresIn: '1h' });
  return { Authorization: `Bearer ${token}` };
}

test('POST /properties responde 400 con el detalle de cada campo', async (t) => {
  const headers = { ...auth(t), 'Content-Type': 'application/json' };
  const response = await fetch(`${baseUrl}/api/properties`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ title: '', propertyTypeId: 2, publicationPrice: -5 }),
  });
  const body = await response.json();
  assert.equal(response.status, 400);
  assert.equal(body.message, 'Los datos de la propiedad no son válidos.');
  assert.deepEqual(body.errors, [
    { field: 'title', message: 'El título es obligatorio.' },
    { field: 'publicationPrice', message: 'El precio no puede ser negativo.' },
  ]);
});

async function uploadPhoto(t, { type, name, size = 10 }) {
  t.mock.method(propertyRepository, 'findPropertyById', async () => ({ id: '7', ownerId: '5', status: 'draft' }));
  const form = new FormData();
  form.append('photos', new Blob([Buffer.alloc(size)], { type }), name);
  return fetch(`${baseUrl}/api/properties/7/photos`, { method: 'POST', headers: auth(t), body: form });
}

test('fotos: un archivo que no es imagen responde 400 diciendo cuál', async (t) => {
  const response = await uploadPhoto(t, { type: 'application/pdf', name: 'escrituras.pdf' });
  const body = await response.json();
  assert.equal(response.status, 400);
  assert.equal(body.message, 'La foto «escrituras.pdf» no es una imagen JPG, PNG o WebP.');
  assert.equal(body.errors[0].field, 'photos');
});

test('fotos: HEIC del iPhone explica cómo convertirla', async (t) => {
  const response = await uploadPhoto(t, { type: 'image/heic', name: 'IMG_0001.HEIC' });
  const body = await response.json();
  assert.equal(response.status, 400);
  assert.match(body.message, /formato HEIC \(iPhone\)/);
});

test('fotos: una imagen de más de 5 MB responde 400 (antes era 500)', async (t) => {
  const response = await uploadPhoto(t, { type: 'image/jpeg', name: 'grande.jpg', size: 5 * 1024 * 1024 + 1 });
  const body = await response.json();
  assert.equal(response.status, 400);
  assert.equal(body.message, 'Una de las fotos pesa más de 5 MB. Reduce su tamaño e inténtalo de nuevo.');
});

// ---------------------------------------------------------------- Alta: sin duplicados

async function postProperty(t, { duplicate }) {
  t.mock.method(propertyRepository, 'findPropertyTypeById', async () => ({ id: 2, isActive: true }));
  const created = t.mock.method(propertyRepository, 'createProperty', async () => ({ id: '90', title: 'Casa en Tula' }));
  t.mock.method(propertyRepository, 'findRecentDuplicateDraft', async () =>
    duplicate ? { id: '77', title: 'Casa en Tula', status: 'draft' } : null,
  );
  const response = await fetch(`${baseUrl}/api/properties`, {
    method: 'POST',
    headers: { ...auth(t), 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Casa en Tula', propertyTypeId: 2 }),
  });
  return { response, body: await response.json(), created };
}

test('alta: la primera vez crea la propiedad (201)', async (t) => {
  const { response, body, created } = await postProperty(t, { duplicate: false });
  assert.equal(response.status, 201);
  assert.equal(body.property.id, '90');
  assert.equal(created.mock.callCount(), 1);
});

test('alta: un reintento idéntico devuelve el borrador ya creado y no duplica (200)', async (t) => {
  const { response, body, created } = await postProperty(t, { duplicate: true });
  assert.equal(response.status, 200);
  assert.equal(body.property.id, '77');
  assert.equal(body.duplicate, true);
  assert.equal(created.mock.callCount(), 0);
});
