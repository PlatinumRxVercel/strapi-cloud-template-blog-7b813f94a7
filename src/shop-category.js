'use strict';

const { errors } = require('@strapi/utils');
const { attributes } = require('./api/shop-category/content-types/shop-category/schema.json');

const uid = 'api::shop-category.shop-category';
const slugPattern = new RegExp(attributes.slug.regex);

function registerShopCategoryMiddleware(strapi) {
  strapi.documents.use(async (context, next) => {
    if (context.uid !== uid) return next();

    const { action, params } = context;
    const { data, documentId } = params ?? {};
    const categories = strapi.documents(uid);

    if (action === 'clone') {
      throw new errors.ValidationError('Create a new shop category through the catalog upload.');
    }

    // Strapi defers required, format, and unique-field checks until publication.
    if (action === 'create') {
      const slug = data?.slug;
      if (typeof slug !== 'string' || !slugPattern.test(slug) ||
          slug.split('/').some((segment) => segment === '.' || segment === '..')) {
        throw new errors.ValidationError('A shop category requires a valid relative URL path.');
      }
      if (typeof data.title !== 'string' || !data.title.trim()) {
        throw new errors.ValidationError('A shop category requires a title.');
      }
      const existing = await categories.findFirst({
        filters: { slug },
        fields: ['slug'],
      });
      if (existing) {
        throw new errors.ValidationError('A shop category already uses this slug.');
      }
    }

    if (action === 'update' && Object.hasOwn(data ?? {}, 'slug')) {
      const existing = await categories.findOne({ documentId, fields: ['slug'] });
      if (!existing || existing.slug !== data.slug) {
        throw new errors.ValidationError('The shop category slug is read-only after creation.');
      }
    }

    // The REST service defaults to published. Use the separate publish action to go live.
    if (action === 'create' || action === 'update') {
      context.params = { ...params, status: 'draft' };
    }

    return next();
  });
}

async function configureShopCategorySlug(strapi) {
  const contentType = strapi.contentTypes[uid];
  const service = strapi.plugin('content-manager').service('content-types');
  const current = await service.findConfiguration(contentType);
  const slugMetadata = current.metadatas.slug;

  await service.updateConfiguration(contentType, {
    ...current,
    metadatas: {
      ...current.metadatas,
      slug: {
        ...slugMetadata,
        edit: {
          ...slugMetadata.edit,
          editable: false,
        },
      },
    },
  });
}

module.exports = { registerShopCategoryMiddleware, configureShopCategorySlug };
