const propertyDetailRepository = require('../repositories/property-detail.repository');
const propertyRepository = require('../repositories/property.repository');

const { isValidId } = propertyRepository;

/**
 * HU-012 · Consultar ficha detallada de una propiedad.
 *
 * GET /api/properties/:id (público, no requiere sesión)
 *   200 → { property, notes }        publicación activa
 *   404 → { message }                no existe, fue eliminada o nunca se publicó (borrador)
 *   410 → { message, available }     estaba publicada pero se desactivó o se retiró
 */

const NOT_FOUND_MESSAGE = 'La propiedad no existe o no está publicada.';
const UNAVAILABLE_MESSAGE = 'Esta publicación ya no está disponible.';

// Estados que alguna vez estuvieron publicados y ya no se presentan como disponibles.
const UNAVAILABLE_STATUSES = new Set(['inactive', 'withdrawn']);

// Textos para que el cliente distinga el precio del vendedor de la estimación y
// rotule las distancias (reglas de negocio de HU-012, HU-007 y HU-009).
const NOTES = {
  publicationPrice: 'Precio vigente definido por el vendedor.',
  estimate:
    'Estimación orientativa generada con IA. No es el precio de venta ni un avalúo oficial.',
  nearbyPlaces: 'Las distancias son aproximadas.',
};

async function getPublicProperty(req, res, next) {
  try {
    const { id } = req.params;

    // Un id mal formado no puede identificar una propiedad: misma respuesta que inexistente.
    if (!isValidId(id)) {
      return res.status(404).json({ message: NOT_FOUND_MESSAGE });
    }

    const row = await propertyDetailRepository.findPropertyForDetail(id);

    if (!row || row.status === 'draft') {
      return res.status(404).json({ message: NOT_FOUND_MESSAGE });
    }

    if (UNAVAILABLE_STATUSES.has(row.status)) {
      return res.status(410).json({ message: UNAVAILABLE_MESSAGE, available: false });
    }

    if (row.status !== 'active') {
      return res.status(404).json({ message: NOT_FOUND_MESSAGE });
    }

    const relations = await propertyDetailRepository.findDetailRelations(id);

    return res.status(200).json({
      property: propertyDetailRepository.toPropertyDetail(row, relations),
      notes: NOTES,
    });
  } catch (error) {
    return next(error);
  }
}

const PREVIEW_NOT_FOUND_MESSAGE = 'La propiedad no existe.';
const PREVIEW_FORBIDDEN_MESSAGE = 'Solo puedes ver la vista previa de tus propias propiedades.';

/**
 * Vista previa de una propiedad propia.
 *
 * GET /api/properties/mine/:id/preview (requiere sesión)
 *   200 → { property, notes }   misma ficha que ven los compradores, más su `status`,
 *                               aunque sea borrador, esté inactiva o retirada
 *   403 → { message }           la propiedad es de otro usuario
 *   404 → { message }           no existe o fue eliminada
 */
async function getOwnPropertyPreview(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidId(id)) {
      return res.status(404).json({ message: PREVIEW_NOT_FOUND_MESSAGE });
    }

    const owned = await propertyRepository.findPropertyById(id);
    if (!owned) {
      return res.status(404).json({ message: PREVIEW_NOT_FOUND_MESSAGE });
    }
    if (owned.ownerId !== String(req.auth.userId)) {
      return res.status(403).json({ message: PREVIEW_FORBIDDEN_MESSAGE });
    }

    const [row, relations] = await Promise.all([
      propertyDetailRepository.findPropertyForDetail(id),
      propertyDetailRepository.findDetailRelations(id),
    ]);
    if (!row) {
      return res.status(404).json({ message: PREVIEW_NOT_FOUND_MESSAGE });
    }

    return res.status(200).json({
      property: { ...propertyDetailRepository.toPropertyDetail(row, relations), status: row.status },
      notes: NOTES,
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  getPublicProperty,
  getOwnPropertyPreview,
  PREVIEW_NOT_FOUND_MESSAGE,
  PREVIEW_FORBIDDEN_MESSAGE,
  NOT_FOUND_MESSAGE,
  UNAVAILABLE_MESSAGE,
  NOTES,
};
