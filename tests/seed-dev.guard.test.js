const test = require("node:test");
const assert = require("node:assert/strict");
const { assertDevDatabase } = require("../scripts/seed-dev");

const DEV =
  "postgres://u:p@srv-dev.postgres.database.azure.com:5432/terravalle?sslmode=require";
const PROD =
  "postgres://u:p@srv-prod.postgres.database.azure.com:5432/terravalle?sslmode=require";

test("seed:dev acepta una base terminada en _dev", () => {
  assert.equal(
    assertDevDatabase("postgres://u:p@localhost:5432/terravalle_dev", ""),
    "terravalle_dev",
  );
});

test("seed:dev rechaza una base sin _dev si no se confirmó servidor y base", () => {
  assert.throws(
    () => assertDevDatabase(DEV, ""),
    /SEED_DEV_TARGET=srv-dev\.postgres\.database\.azure\.com\/terravalle/,
  );
});

test("seed:dev acepta la base confirmada con su servidor exacto", () => {
  assert.equal(
    assertDevDatabase(DEV, "srv-dev.postgres.database.azure.com/terravalle"),
    "terravalle",
  );
});

test("seed:dev rechaza otro servidor aunque la base se llame igual", () => {
  assert.throws(() =>
    assertDevDatabase(PROD, "srv-dev.postgres.database.azure.com/terravalle"),
  );
});

test("seed:dev exige MIGRATION_DATABASE_URL", () => {
  assert.throws(() => assertDevDatabase("", ""), /MIGRATION_DATABASE_URL/);
});

const { PROPERTIES, PHOTOS, USERS, FAVORITES } = require('../scripts/seed-dev');

test('el dataset de desarrollo tiene 50 propiedades con títulos únicos', () => {
  assert.equal(PROPERTIES.length, 50);
  assert.equal(new Set(PROPERTIES.map((property) => property.title)).size, 50);
});

test('el dataset cubre todos los estados de una publicación', () => {
  const count = (status) => PROPERTIES.filter((property) => property.status === status).length;
  assert.deepEqual(
    { active: count('active'), inactive: count('inactive'), withdrawn: count('withdrawn'), draft: count('draft') },
    { active: 40, inactive: 4, withdrawn: 3, draft: 3 },
  );
});

test('los favoritos apuntan a propiedades del dataset y a cuentas existentes', () => {
  const titles = new Set(PROPERTIES.map((property) => property.title));
  const users = new Set(USERS.map((user) => user.key));
  for (const [userKey, favoriteTitles] of Object.entries(FAVORITES)) {
    assert.ok(users.has(userKey));
    for (const title of favoriteTitles) assert.ok(titles.has(title), title);
  }
});

test('las propiedades generadas usan solo valores que acepta la API', () => {
  const conditions = ['excelente', 'bueno', 'regular', 'malo'];
  const qualities = ['economica', 'media', 'residencial', 'lujo'];
  for (const property of PROPERTIES) {
    const construction = property.features?.construction;
    if (construction) {
      assert.ok(conditions.includes(construction.condition), property.title);
      assert.ok(qualities.includes(construction.quality), property.title);
    }
    assert.ok(property.price === null || property.price >= 0);
  }
});

test('casas y departamentos llevan fotos reales; terrenos y borradores no', () => {
  assert.equal(PHOTOS.length, PROPERTIES.length);
  const primaries = new Set();
  PROPERTIES.forEach((property, index) => {
    const photos = PHOTOS[index];
    if (property.status === 'draft' || property.type === 'Terreno') {
      assert.equal(photos.length, 0, property.title);
      return;
    }
    assert.equal(photos.length, property.type === 'Departamento' ? 3 : 4, property.title);
    for (const url of photos) {
      assert.match(url, /^https:\/\/raw\.githubusercontent\.com\/emanhamed\/Houses-dataset\/.+\.jpg$/);
    }
    primaries.add(photos[0]);
  });
  assert.equal(primaries.size, PHOTOS.filter((photos) => photos.length).length, 'sin fotos repetidas');
});
