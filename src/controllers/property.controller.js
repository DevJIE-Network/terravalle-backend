const {
  createPropertySchema,
} = require('../schemas/property.schema');

const {
  saveCharacteristicsSchema,
  toCharacteristicsRecord,
} = require(
  '../schemas/property-characteristics.schema',
);

const {
  saveLocationSchema,
  createNearbyPlaceSchema,
} = require(
  '../schemas/property-location.schema',
);

const propertyRepository = require(
  '../repositories/property.repository',
);

const serviceRepository = require(
  '../repositories/service.repository',
);

const userRepository = require('../repositories/user.repository');

const {
  STATUS_TRANSITIONS,
  updatePropertySchema,
  toPropertyUpdate,
  changeStatusSchema,
  toStatusChange,
  listPropertiesQuerySchema,
  toListOptions,
} = require(
  '../schemas/property-management.schema',
);

const {
  saveServicesSchema,
  uniqueServiceIds,
} = require(
  '../schemas/property-services.schema',
);

const {
  listPublicPropertiesQuerySchema,
} = require('../schemas/property-catalog.schema');

const PROPERTY_NOT_FOUND_MESSAGE =
  'Propiedad no encontrada.';

const NOT_OWNER_MESSAGE =
  'No tienes permiso para modificar esta propiedad.';

const NOT_OWNER_VIEW_MESSAGE =
  'No tienes permiso para consultar esta propiedad.';

const CONTACT_NOT_AVAILABLE_MESSAGE =
  'El contacto no está disponible para esta propiedad.';

/**
 * HU-004
 * Registra una nueva propiedad.
 */
async function createProperty(
  req,
  res,
  next,
) {
  const result =
    createPropertySchema.safeParse(
      req.body,
    );

  if (!result.success) {
    return res.status(400).json({
      message:
        'Los datos de la propiedad no son válidos.',

      errors:
        result.error.issues.map(
          (issue) => ({
            field:
              issue.path.join('.'),
            message:
              issue.message,
          }),
        ),
    });
  }

  try {
    const {
      title,
      propertyTypeId,
      description,
      publicationPrice,
    } = result.data;

    const propertyType =
      await propertyRepository
        .findPropertyTypeById(
          propertyTypeId,
        );

    if (
      !propertyType ||
      !propertyType.isActive
    ) {
      return res.status(400).json({
        message:
          'El tipo de propiedad seleccionado no es válido.',
      });
    }

    const fields = {
      ownerId: req.auth.userId,
      propertyTypeId,
      title,
      description,
      publicationPrice,
    };

    // Un reintento del mismo alta (doble toque, o la conexión se cortó mientras el
    // servidor arrancaba) devuelve el borrador ya creado en lugar de duplicarlo.
    const existing =
      await propertyRepository.findRecentDuplicateDraft(fields);
    if (existing) {
      return res.status(200).json({
        message:
          'Esta propiedad ya estaba registrada; continuamos con ella.',
        property: existing,
        duplicate: true,
      });
    }

    const property =
      await propertyRepository.createProperty(fields);

    return res.status(201).json({
      message:
        'Propiedad registrada correctamente.',
      property,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * Comprueba que una propiedad exista
 * y pertenezca al usuario autenticado.
 */
async function loadOwnedProperty(
  propertyId,
  userId,
  res,
  forbiddenMessage =
    NOT_OWNER_MESSAGE,
) {
  const property =
    await propertyRepository
      .findPropertyById(
        propertyId,
      );

  if (!property) {
    res.status(404).json({
      message:
        PROPERTY_NOT_FOUND_MESSAGE,
    });

    return null;
  }

  if (
    property.ownerId !==
    String(userId)
  ) {
    res.status(403).json({
      message:
        forbiddenMessage,
    });

    return null;
  }

  return property;
}

/**
 * HU-020
 * Guarda las fotografías
 * de una propiedad.
 */
async function uploadPhotos(
  req,
  res,
  next,
) {
  try {
    const { propertyId } =
      req.params;

    const property =
      await loadOwnedProperty(
        propertyId,
        req.auth.userId,
        res,
      );

    if (!property) {
      return undefined;
    }

    if (
      !req.files ||
      req.files.length === 0
    ) {
      return res.status(400).json({
        message:
          'Selecciona al menos una fotografía.',
      });
    }

    let primaryIndex = Number(
      req.body.primaryIndex ?? 0,
    );

    if (
      !Number.isInteger(
        primaryIndex,
      ) ||
      primaryIndex < 0 ||
      primaryIndex >=
        req.files.length
    ) {
      primaryIndex = 0;
    }

    const photos = [];

    for (
      let index = 0;
      index < req.files.length;
      index += 1
    ) {
      const file =
        req.files[index];

      const photo =
        await propertyRepository
          .createPhoto({
            propertyId:
              property.id,

            imageUrl:
              `/uploads/properties/${file.filename}`,

            storageKey:
              file.filename,

            mimeType:
              file.mimetype,

            fileSizeBytes:
              file.size,

            isPrimary:
              index ===
              primaryIndex,

            sortOrder:
              index,
          });

      photos.push(photo);
    }

    return res.status(201).json({
      message:
        'Fotografías guardadas correctamente.',
      photos,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * HU-005
 * Registra o actualiza
 * dimensiones y características.
 */
async function saveCharacteristics(
  req,
  res,
  next,
) {
  try {
    const property =
      await loadOwnedProperty(
        req.params.id,
        req.auth.userId,
        res,
      );

    if (!property) {
      return undefined;
    }

    const result =
      saveCharacteristicsSchema
        .safeParse(
          req.body,
        );

    if (!result.success) {
      return res.status(400).json({
        message:
          'Las dimensiones y características no son válidas.',

        errors:
          result.error.issues.map(
            (issue) => ({
              field:
                issue.path.join(
                  '.',
                ),
              message:
                issue.message,
            }),
          ),
      });
    }

    const characteristics =
      await propertyRepository
        .upsertCharacteristics(
          property.id,
          toCharacteristicsRecord(
            result.data,
          ),
        );

    return res.status(200).json({
      message:
        'Dimensiones y características guardadas correctamente.',
      characteristics,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * HU-005
 * Consulta dimensiones
 * y características.
 */
async function getCharacteristics(
  req,
  res,
  next,
) {
  try {
    const property =
      await loadOwnedProperty(
        req.params.id,
        req.auth.userId,
        res,
        NOT_OWNER_VIEW_MESSAGE,
      );

    if (!property) {
      return undefined;
    }

    const characteristics =
      await propertyRepository
        .findCharacteristicsByPropertyId(
          property.id,
        );

    return res.status(200).json({
      characteristics,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * HU-006
 * Consulta los servicios
 * registrados en una propiedad.
 */
async function getServices(
  req,
  res,
  next,
) {
  try {
    const property =
      await loadOwnedProperty(
        req.params.id,
        req.auth.userId,
        res,
        NOT_OWNER_VIEW_MESSAGE,
      );

    if (!property) {
      return undefined;
    }

    const services =
      await serviceRepository
        .findServicesByPropertyId(
          property.id,
        );

    return res.status(200).json({
      services,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * HU-006
 * Registra o actualiza
 * los servicios disponibles.
 */
async function saveServices(
  req,
  res,
  next,
) {
  try {
    const property =
      await loadOwnedProperty(
        req.params.id,
        req.auth.userId,
        res,
      );

    if (!property) {
      return undefined;
    }

    const result =
      saveServicesSchema.safeParse(
        req.body,
      );

    if (!result.success) {
      return res.status(400).json({
        message:
          'La selección de servicios no es válida.',

        errors:
          result.error.issues.map(
            (issue) => ({
              field:
                issue.path.join(
                  '.',
                ),
              message:
                issue.message,
            }),
          ),
      });
    }

    const serviceIds =
      uniqueServiceIds(
        result.data.serviceIds,
      );

    const validServices =
      await serviceRepository
        .findActiveServicesByIds(
          serviceIds,
        );

    if (
      validServices.length !==
      serviceIds.length
    ) {
      const validIds =
        new Set(
          validServices.map(
            (service) =>
              service.id,
          ),
        );

      const invalidIds =
        serviceIds.filter(
          (id) =>
            !validIds.has(id),
        );

      return res.status(400).json({
        message:
          'Uno o más servicios no existen o no están disponibles.',
        invalidServiceIds:
          invalidIds,
      });
    }

    const services =
      await serviceRepository
        .replacePropertyServices(
          property.id,
          serviceIds,
        );

    return res.status(200).json({
      message:
        'Servicios de la propiedad guardados correctamente.',
      services,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * HU-007
 * Consulta la ubicación
 * principal de una propiedad.
 */
async function getLocation(
  req,
  res,
  next,
) {
  try {
    const property =
      await loadOwnedProperty(
        req.params.id,
        req.auth.userId,
        res,
        NOT_OWNER_VIEW_MESSAGE,
      );

    if (!property) {
      return undefined;
    }

    const location =
      await propertyRepository
        .findLocationByPropertyId(
          property.id,
        );

    return res.status(200).json({
      location,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * HU-007
 * Registra o actualiza
 * la ubicación principal.
 */
async function saveLocation(
  req,
  res,
  next,
) {
  try {
    const property =
      await loadOwnedProperty(
        req.params.id,
        req.auth.userId,
        res,
      );

    if (!property) {
      return undefined;
    }

    const result =
      saveLocationSchema.safeParse(
        req.body,
      );

    if (!result.success) {
      return res.status(400).json({
        message:
          'La ubicación proporcionada no es válida.',

        errors:
          result.error.issues.map(
            (issue) => ({
              field:
                issue.path.join(
                  '.',
                ),
              message:
                issue.message,
            }),
          ),
      });
    }

    const location =
      await propertyRepository
        .upsertLocation(
          property.id,
          result.data,
        );

    return res.status(200).json({
      message:
        'Ubicación guardada correctamente.',
      location,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * HU-007
 * Consulta el catálogo
 * de categorías de lugares cercanos.
 */
async function getNearbyPlaceCategories(
  req,
  res,
  next,
) {
  try {
    const categories =
      await propertyRepository
        .findNearbyPlaceCategories();

    return res.status(200).json({
      categories,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * HU-007
 * Consulta lugares cercanos
 * de una propiedad.
 */
async function getNearbyPlaces(
  req,
  res,
  next,
) {
  try {
    const property =
      await loadOwnedProperty(
        req.params.id,
        req.auth.userId,
        res,
        NOT_OWNER_VIEW_MESSAGE,
      );

    if (!property) {
      return undefined;
    }

    const nearbyPlaces =
      await propertyRepository
        .findNearbyPlacesByPropertyId(
          property.id,
        );

    return res.status(200).json({
      nearbyPlaces,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * HU-007
 * Registra manualmente
 * un punto cercano.
 */
async function addNearbyPlace(
  req,
  res,
  next,
) {
  try {
    const property =
      await loadOwnedProperty(
        req.params.id,
        req.auth.userId,
        res,
      );

    if (!property) {
      return undefined;
    }

    const result =
      createNearbyPlaceSchema
        .safeParse(
          req.body,
        );

    if (!result.success) {
      return res.status(400).json({
        message:
          'Los datos del punto cercano no son válidos.',

        errors:
          result.error.issues.map(
            (issue) => ({
              field:
                issue.path.join(
                  '.',
                ),
              message:
                issue.message,
            }),
          ),
      });
    }

    const category =
      await propertyRepository
        .findNearbyPlaceCategoryById(
          result.data.categoryId,
        );

    if (
      !category ||
      !category.isActive
    ) {
      return res.status(400).json({
        message:
          'La categoría seleccionada no existe o no está disponible.',
      });
    }

    const nearbyPlace =
      await propertyRepository
        .createNearbyPlace({
          propertyId:
            property.id,

          categoryId:
            result.data.categoryId,

          name:
            result.data.name,

          approximateDistanceM:
            result.data
              .approximateDistanceM,

          latitude:
            result.data.latitude,

          longitude:
            result.data.longitude,
        });

    return res.status(201).json({
      message:
        'Punto cercano registrado correctamente.',
      nearbyPlace,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * HU-007
 * Elimina un punto cercano
 * de una propiedad.
 */
async function removeNearbyPlace(
  req,
  res,
  next,
) {
  try {
    const property =
      await loadOwnedProperty(
        req.params.id,
        req.auth.userId,
        res,
      );

    if (!property) {
      return undefined;
    }

    const deleted =
      await propertyRepository
        .deleteNearbyPlace(
          property.id,
          req.params.placeId,
        );

    if (!deleted) {
      return res.status(404).json({
        message:
          'El punto cercano no fue encontrado.',
      });
    }

    return res.status(200).json({
      message:
        'Punto cercano eliminado correctamente.',
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * HU-008
 */

const WITHDRAWN_MESSAGE =
  'La propiedad fue retirada y ya no se puede modificar.';

const STATUS_CONFLICT_MESSAGE =
  'El estado de la propiedad cambió. Actualiza la información e inténtalo de nuevo.';

const withValidationErrors = (
  res,
  message,
  error,
) =>
  res.status(400).json({
    message,
    errors: error.issues.map(
      (issue) => ({
        field:
          issue.path.join('.'),
        message:
          issue.message,
      }),
    ),
  });

/**
 * HU-010 / HU-011: catálogo público resumido, sin datos del propietario.
 * Sin parámetros devuelve el catálogo general; con filtros devuelve solo las propiedades
 * activas que cumplen TODOS los criterios.
 */
async function listPublicProperties(req, res, next) {
  try {
    const result = listPublicPropertiesQuerySchema.safeParse(req.query);

    if (!result.success) {
      return withValidationErrors(
        res,
        'Los parámetros de búsqueda no son válidos.',
        result.error,
      );
    }

    const { page, limit, filters } = result.data;

    // Regla de negocio: los servicios del filtro deben pertenecer al catálogo de TerraValle.
    if (filters.serviceIds) {
      const catalog = await serviceRepository.findActiveServicesByIds(filters.serviceIds);
      const known = new Set(catalog.map((service) => service.id));
      const unknown = filters.serviceIds.filter((id) => !known.has(id));

      if (unknown.length > 0) {
        return res.status(400).json({
          message: 'Los parámetros de búsqueda no son válidos.',
          errors: [{
            field: 'serviceIds',
            message: `Los siguientes servicios no pertenecen al catálogo de TerraValle: ${unknown.join(', ')}.`,
          }],
        });
      }
    }

    const [total, properties] = await Promise.all([
      propertyRepository.countPublicProperties(filters),
      propertyRepository.findPublicProperties({ limit, offset: (page - 1) * limit, filters }),
    ]);
    const totalPages = Math.ceil(total / limit);
    const hasFilters = Object.keys(filters).length > 0;

    return res.status(200).json({
      properties,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
      // Solo cuando hay búsqueda activa: sin filtros la respuesta es la del catálogo general.
      ...(hasFilters && { filters }),
      ...(hasFilters && total === 0 && {
        message: 'No se encontraron propiedades que cumplan los filtros seleccionados.',
      }),
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * HU-008
 * Lista únicamente las propiedades
 * del vendedor autenticado.
 */
async function listMyProperties(
  req,
  res,
  next,
) {
  try {
    const result =
      listPropertiesQuerySchema
        .safeParse(
          req.query,
        );

    if (!result.success) {
      return withValidationErrors(
        res,
        'Los filtros de consulta no son válidos.',
        result.error,
      );
    }

    const {
      status,
      page,
      limit,
    } = toListOptions(
      result.data,
    );

    const ownerId =
      String(
        req.auth.userId,
      );

    const [
      total,
      properties,
    ] = await Promise.all([
      propertyRepository
        .countPropertiesByOwnerId(
          ownerId,
          status,
        ),

      propertyRepository
        .findPropertiesByOwnerId(
          ownerId,
          {
            status,
            limit,
            offset:
              (page - 1) *
              limit,
          },
        ),
    ]);

    return res.status(200).json({
      properties,

      pagination: {
        page,
        limit,
        total,

        totalPages:
          Math.ceil(
            total / limit,
          ),
      },
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * HU-008
 * Consulta el detalle
 * de una propiedad del vendedor.
 */
async function getMyProperty(
  req,
  res,
  next,
) {
  try {
    const property =
      await loadOwnedProperty(
        req.params.id,
        req.auth.userId,
        res,
        NOT_OWNER_VIEW_MESSAGE,
      );

    if (!property) {
      return undefined;
    }

    return res.status(200).json({
      property,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * HU-008
 * Edita los datos permitidos
 * de una propiedad propia.
 */
async function updateProperty(
  req,
  res,
  next,
) {
  try {
    const property =
      await loadOwnedProperty(
        req.params.id,
        req.auth.userId,
        res,
      );

    if (!property) {
      return undefined;
    }

    if (
      property.status ===
      'withdrawn'
    ) {
      return res.status(409).json({
        message:
          WITHDRAWN_MESSAGE,
      });
    }

    const result =
      updatePropertySchema
        .safeParse(
          req.body,
        );

    if (!result.success) {
      return withValidationErrors(
        res,
        'Los datos de la propiedad no son válidos.',
        result.error,
      );
    }

    const fields =
      toPropertyUpdate(
        result.data,
      );

    if (
      fields.propertyTypeId !==
      undefined
    ) {
      const propertyType =
        await propertyRepository
          .findPropertyTypeById(
            fields.propertyTypeId,
          );

      if (
        !propertyType ||
        !propertyType.isActive
      ) {
        return res.status(400).json({
          message:
            'El tipo de propiedad seleccionado no es válido.',
        });
      }
    }

    const updated =
      await propertyRepository
        .updateProperty(
          property.id,
          String(
            req.auth.userId,
          ),
          fields,
        );

    if (!updated) {
      return res.status(409).json({
        message:
          STATUS_CONFLICT_MESSAGE,
      });
    }

    return res.status(200).json({
      message:
        'Propiedad actualizada correctamente.',
      property:
        updated,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * HU-008
 * Activa o desactiva una propiedad.
 */
async function changePropertyStatus(
  req,
  res,
  next,
) {
  try {
    const property =
      await loadOwnedProperty(
        req.params.id,
        req.auth.userId,
        res,
      );

    if (!property) {
      return undefined;
    }

    const result =
      changeStatusSchema.safeParse(
        req.body,
      );

    if (!result.success) {
      return withValidationErrors(
        res,
        'El cambio de estado no es válido.',
        result.error,
      );
    }

    const {
      status: newStatus,
      reason,
    } = toStatusChange(
      result.data,
    );

    if (
      property.status ===
      'withdrawn'
    ) {
      return res.status(409).json({
        message:
          WITHDRAWN_MESSAGE,
      });
    }

    if (
      property.status ===
      newStatus
    ) {
      return res.status(409).json({
        message:
          `La propiedad ya está en estado "${newStatus}".`,
      });
    }

    if (
      !STATUS_TRANSITIONS[
        property.status
      ]?.includes(
        newStatus,
      )
    ) {
      return res.status(409).json({
        message:
          `No se puede cambiar una propiedad de "${property.status}" a "${newStatus}".`,
      });
    }

    const updated =
      await propertyRepository
        .changePropertyStatus({
          propertyId:
            property.id,

          ownerId:
            String(
              req.auth.userId,
            ),

          previousStatus:
            property.status,

          newStatus,
          reason,
        });

    if (!updated) {
      return res.status(409).json({
        message:
          STATUS_CONFLICT_MESSAGE,
      });
    }

    return res.status(200).json({
      message:
        newStatus === 'active'
          ? 'La propiedad está activa y visible en el catálogo.'
          : 'La propiedad se desactivó y ya no aparece en el catálogo.',

      property:
        updated,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * HU-008
 * Retira una propiedad propia.
 */
async function withdrawProperty(
  req,
  res,
  next,
) {
  try {
    const property =
      await loadOwnedProperty(
        req.params.id,
        req.auth.userId,
        res,
      );

    if (!property) {
      return undefined;
    }

    if (
      property.status ===
      'withdrawn'
    ) {
      return res.status(409).json({
        message:
          WITHDRAWN_MESSAGE,
      });
    }

    const updated =
      await propertyRepository
        .changePropertyStatus({
          propertyId:
            property.id,

          ownerId:
            String(
              req.auth.userId,
            ),

          previousStatus:
            property.status,

          newStatus:
            'withdrawn',

          reason:
            'Retirada por el propietario',
        });

    if (!updated) {
      return res.status(409).json({
        message:
          STATUS_CONFLICT_MESSAGE,
      });
    }

    return res.status(200).json({
      message:
        'La propiedad se retiró correctamente.',

      property:
        updated,
    });
  } catch (error) {
    return next(error);
  }
}

/** Teléfono o correo de contacto del perfil del vendedor, si los capturó y su cuenta está activa. */
async function findOwnerProfileContact(ownerId) {
  const owner = await userRepository.findById(ownerId);
  if (!owner || owner.isActive === false) return null;
  const phone = typeof owner.phone === 'string' ? owner.phone.trim() : '';
  if (phone) return { type: 'phone', value: phone };
  const email = typeof owner.contactEmail === 'string' ? owner.contactEmail.trim() : '';
  if (email) return { type: 'email', value: email };
  return null;
}

/**
 * HU-013 · Obtiene el medio de contacto autorizado por el vendedor
 * para una propiedad activa.
 * Consulta pública: no requiere autenticación.
 */
async function getContact(req, res, next) {
  try {
    const { id } = req.params;

    // Validar ID de propiedad
    if (!propertyRepository.isValidId(id)) {
      return res.status(400).json({
        message: 'El identificador de propiedad no es válido.',
      });
    }

    // Buscar la propiedad
    const property =
      await propertyRepository.findPropertyById(id);

    if (!property) {
      return res.status(404).json({
        message: PROPERTY_NOT_FOUND_MESSAGE,
      });
    }

    // La propiedad debe estar activa/publicada
    if (property.status !== 'active') {
      return res.status(404).json({
        message: CONTACT_NOT_AVAILABLE_MESSAGE,
      });
    }

    // Debe tener vendedor asociado
    if (!property.ownerId) {
      return res.status(404).json({
        message: CONTACT_NOT_AVAILABLE_MESSAGE,
      });
    }

    // Obtener los canales de contacto autorizados
    const contactChannels =
      await propertyRepository.findContactChannelsByPropertyId(id);

    if (contactChannels && contactChannels.length > 0) {
      // Retornar el primer canal autorizado (mínimo necesario)
      const contact = contactChannels[0];
      return res.status(200).json({
        contact: {
          type: contact.channelType,
          value: contact.contactValue,
        },
      });
    }

    // Sin canal propio de la propiedad se usan los datos de contacto que el vendedor
    // capturó en su perfil (teléfono y luego correo de contacto). El correo con el que
    // inicia sesión nunca se expone.
    const profileContact = await findOwnerProfileContact(property.ownerId);
    if (!profileContact) {
      return res.status(404).json({
        message: CONTACT_NOT_AVAILABLE_MESSAGE,
      });
    }

    return res.status(200).json({ contact: profileContact });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  // HU-010
  listPublicProperties,

  // HU-008
  listMyProperties,
  getMyProperty,
  updateProperty,
  changePropertyStatus,
  withdrawProperty,

  // HU-013
  getContact,

  // HU-004
  createProperty,

  // HU-020
  uploadPhotos,

  // HU-005
  saveCharacteristics,
  getCharacteristics,

  // HU-006
  getServices,
  saveServices,

  // HU-007
  getLocation,
  saveLocation,
  getNearbyPlaceCategories,
  getNearbyPlaces,
  addNearbyPlace,
  removeNearbyPlace,

  // Compartidos con HU-009
  loadOwnedProperty,
  NOT_OWNER_VIEW_MESSAGE,
};
