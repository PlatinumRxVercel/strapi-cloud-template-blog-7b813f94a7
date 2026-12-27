"use strict";

const fs = require("fs-extra");
const path = require("path");
const mime = require("mime-types");
const {
  categories,
  authors,
  articles,
  global,
  about,
} = require("../data/data.json");

async function seedExampleApp() {
  const shouldImportSeedData = await isFirstRun();

  if (shouldImportSeedData) {
    try {
      console.log("Setting up the template...");
      await importSeedData();
      console.log("Ready to go");
    } catch (error) {
      console.log("Could not import seed data");
      console.error(error);
    }
  } else {
    console.log(
      "Seed data has already been imported. We cannot reimport unless you clear your database first.",
    );
  }
}

async function isFirstRun() {
  const pluginStore = strapi.store({
    environment: strapi.config.environment,
    type: "type",
    name: "setup",
  });
  const initHasRun = await pluginStore.get({ key: "initHasRun" });
  await pluginStore.set({ key: "initHasRun", value: true });
  return !initHasRun;
}

async function setPublicPermissions(newPermissions) {
  // Find the ID of the public role
  const publicRole = await strapi
    .query("plugin::users-permissions.role")
    .findOne({
      where: {
        type: "public",
      },
    });

  // Create the new permissions and link them to the public role
  const allPermissionsToCreate = [];
  Object.keys(newPermissions).map((controller) => {
    const actions = newPermissions[controller];
    const permissionsToCreate = actions.map((action) => {
      return strapi.query("plugin::users-permissions.permission").create({
        data: {
          action: `api::${controller}.${controller}.${action}`,
          role: publicRole.id,
        },
      });
    });
    allPermissionsToCreate.push(...permissionsToCreate);
  });
  await Promise.all(allPermissionsToCreate);
}

function getFileSizeInBytes(filePath) {
  const stats = fs.statSync(filePath);
  const fileSizeInBytes = stats["size"];
  return fileSizeInBytes;
}

function getFileData(fileName) {
  const filePath = path.join("data", "uploads", fileName);
  // Parse the file metadata
  const size = getFileSizeInBytes(filePath);
  const ext = fileName.split(".").pop();
  const mimeType = mime.lookup(ext || "") || "";

  return {
    filepath: filePath,
    originalFileName: fileName,
    size,
    mimetype: mimeType,
  };
}

async function uploadFile(file, name) {
  return strapi
    .plugin("upload")
    .service("upload")
    .upload({
      files: file,
      data: {
        fileInfo: {
          alternativeText: `An image uploaded to Strapi called ${name}`,
          caption: name,
          name,
        },
      },
    });
}

// Create an entry and attach files if there are any
async function createEntry({ model, entry }) {
  try {
    // Actually create the entry in Strapi
    await strapi.documents(`api::${model}.${model}`).create({
      data: entry,
    });
  } catch (error) {
    console.error({ model, entry, error });
  }
}

async function checkFileExistsBeforeUpload(files) {
  const existingFiles = [];
  const uploadedFiles = [];
  const filesCopy = [...files];

  for (const fileName of filesCopy) {
    // Check if the file already exists in Strapi
    const fileWhereName = await strapi.query("plugin::upload.file").findOne({
      where: {
        name: fileName.replace(/\..*$/, ""),
      },
    });

    if (fileWhereName) {
      // File exists, don't upload it
      existingFiles.push(fileWhereName);
    } else {
      // File doesn't exist, upload it
      const fileData = getFileData(fileName);
      const fileNameNoExtension = fileName.split(".").shift();
      const [file] = await uploadFile(fileData, fileNameNoExtension);
      uploadedFiles.push(file);
    }
  }
  const allFiles = [...existingFiles, ...uploadedFiles];
  // If only one file then return only that file
  return allFiles.length === 1 ? allFiles[0] : allFiles;
}

async function updateBlocks(blocks) {
  const updatedBlocks = [];
  for (const block of blocks) {
    if (block.__component === "shared.media") {
      const uploadedFiles = await checkFileExistsBeforeUpload([block.file]);
      // Copy the block to not mutate directly
      const blockCopy = { ...block };
      // Replace the file name on the block with the actual file
      blockCopy.file = uploadedFiles;
      updatedBlocks.push(blockCopy);
    } else if (block.__component === "shared.slider") {
      // Get files already uploaded to Strapi or upload new files
      const existingAndUploadedFiles = await checkFileExistsBeforeUpload(
        block.files,
      );
      // Copy the block to not mutate directly
      const blockCopy = { ...block };
      // Replace the file names on the block with the actual files
      blockCopy.files = existingAndUploadedFiles;
      // Push the updated block
      updatedBlocks.push(blockCopy);
    } else {
      // Just push the block as is
      updatedBlocks.push(block);
    }
  }

  return updatedBlocks;
}

async function importArticles() {
  for (const article of articles) {
    const cover = await checkFileExistsBeforeUpload([`${article.slug}.jpg`]);
    const updatedBlocks = await updateBlocks(article.blocks);

    await createEntry({
      model: "article",
      entry: {
        ...article,
        cover,
        blocks: updatedBlocks,
        // Make sure it's not a draft
        publishedAt: Date.now(),
      },
    });
  }
}

async function importGlobal() {
  const favicon = await checkFileExistsBeforeUpload(["favicon.png"]);
  const shareImage = await checkFileExistsBeforeUpload(["default-image.png"]);
  return createEntry({
    model: "global",
    entry: {
      ...global,
      favicon,
      // Make sure it's not a draft
      publishedAt: Date.now(),
      defaultSeo: {
        ...global.defaultSeo,
        shareImage,
      },
    },
  });
}

async function importAbout() {
  const updatedBlocks = await updateBlocks(about.blocks);

  await createEntry({
    model: "about",
    entry: {
      ...about,
      blocks: updatedBlocks,
      // Make sure it's not a draft
      publishedAt: Date.now(),
    },
  });
}

async function importCategories() {
  for (const category of categories) {
    await createEntry({ model: "category", entry: category });
  }
}

async function importAuthors() {
  for (const author of authors) {
    const avatar = await checkFileExistsBeforeUpload([author.avatar]);

    await createEntry({
      model: "author",
      entry: {
        ...author,
        avatar,
      },
    });
  }
}

async function importSeedData() {
  // Allow read of application content types
  await setPublicPermissions({
    article: ["find", "findOne"],
    category: ["find", "findOne"],
    author: ["find", "findOne"],
    global: ["find", "findOne"],
    about: ["find", "findOne"],
  });

  // Create all entries
  await importCategories();
  await importAuthors();
  await importArticles();
  await importGlobal();
  await importAbout();
}

async function main() {
  const { createStrapi, compileStrapi } = require("@strapi/strapi");

  const appContext = await compileStrapi();
  const app = await createStrapi(appContext).load();

  app.log.level = "error";

  await seedExampleApp();
  await app.destroy();

  process.exit(0);
}

module.exports = async () => {
  await seedExampleApp();
  await pinBlogImageUrlInCoverSlot();
  await configureForms();
};

async function pinBlogImageUrlInCoverSlot() {
  const uid = "api::blog.blog";
  const contentType = strapi.contentTypes[uid];
  const service = strapi.plugin("content-manager")?.service("content-types");
  if (
    !contentType ||
    !service?.findConfiguration ||
    !service?.updateConfiguration
  ) {
    return;
  }

  const current = await service.findConfiguration(contentType);
  const edit = [
    [
      { name: "title", size: 6 },
      { name: "slug", size: 6 },
    ],
    [
      { name: "categories", size: 6 },
      { name: "imageUrl", size: 6 },
    ],
    [{ name: "tags", size: 12 }],
    [{ name: "metaTitle", size: 6 }],
    [{ name: "metaDescription", size: 6 }],
    [{ name: "body", size: 12 }],
  ];

  await service.updateConfiguration(contentType, {
    ...current,
    metadatas: {
      ...current.metadatas,
      imageUrl: {
        ...current.metadatas?.imageUrl,
        edit: {
          ...(current.metadatas?.imageUrl?.edit || {}),
          label: "Image URL",
          description: "CDN URL from the internal dashboard",
          placeholder: "https://",
          visible: true,
          editable: true,
        },
        list: {
          ...(current.metadatas?.imageUrl?.list || {}),
          label: "Image URL",
        },
      },
    },
    layouts: {
      ...current.layouts,
      edit,
    },
  });
}

// Form labels, notes and layout for Disease, Shop Categories and the components they use, one inner array per form row.
// Applied on every startup, so change them here: edits made in "Configure the view" are overwritten.
const formConfigs = {
  "api::shop-category.shop-category": {
    mainField: "title",
    rows: [
      [
        {
          name: "title",
          size: 6,
          label: "Title",
          description: "Set by the catalog upload",
          editable: false,
        },
        // configureShopCategorySlug makes the slug read-only.
        {
          name: "slug",
          size: 6,
          label: "Slug",
          description: "Set by the catalog upload",
        },
      ],
      [
        {
          name: "heading",
          size: 12,
          label: "Heading",
          description: "Used as the page H1",
        },
      ],
      [{ name: "metadata", size: 12, label: "SEO Metadata" }],
      [{ name: "body", size: 12, label: "Body" }],
    ],
  },
  "api::disease.disease": {
    mainField: "title",
    rows: [
      [
        { name: "title", size: 6, label: "Title" },
        { name: "slug", size: 6, label: "Slug" },
      ],
      [
        {
          name: "heroImgUrl",
          size: 6,
          label: "Hero Img URL",
          placeholder:
            "https://plrx.gumlet.io/06e4910c-2b8e-4055-96e7-a4daa07950b3.png",
        },
        {
          name: "tags",
          size: 6,
          label: "Tags",
          description: "Select or add relevant tags",
          mainField: "title",
        },
      ],
      [
        {
          name: "relatedSaltIds",
          size: 6,
          label: "Related Salt IDs",
          description: "Separated by commas",
          placeholder: "101, 102, 103",
        },
        {
          name: "relatedDiseases",
          size: 6,
          label: "Related Diseases",
          mainField: "title",
        },
      ],
      [
        { name: "doctorId", size: 6, label: "Doctor Id", placeholder: "21" },
        {
          name: "doctorId2",
          size: 6,
          label: "Pharmacist Id",
          placeholder: "26",
        },
      ],
      [{ name: "metadata", size: 12, label: "SEO Metadata" }],
      [{ name: "jsonLdSchema", size: 12, label: "JSON-LD Schema" }],
      [{ name: "body", size: 12, label: "Body" }],
    ],
  },
  "disease.metadata": {
    mainField: "metaTitle",
    rows: [
      [
        {
          name: "metaTitle",
          size: 12,
          label: "Title Meta Tag",
          description: "It is a 30-65 characters page title",
        },
        {
          name: "metaDescription",
          size: 12,
          label: "Description Meta Tag",
          description: "It is a 120-320 characters page description",
        },
      ],
      [
        {
          name: "metaKeywords",
          size: 12,
          label: "Keywords Meta Tag",
          description: "Separated by commas",
        },
        {
          name: "ogUrl",
          size: 12,
          label: "OG Img URL",
          description:
            "recommended size is 1200×630 px with a 1.91:1 aspect ratio.",
          placeholder:
            "https://plrx.gumlet.io/06e4910c-2b8e-4055-96e7-a4daa07950b3.png",
        },
      ],
    ],
  },
  "disease.json-ld-schema": {
    mainField: "documentId",
    rows: [
      [
        {
          name: "possibleComplications",
          size: 12,
          label: "Possible Complications",
          description: "Separated by commas",
        },
        {
          name: "signOrSymptoms",
          size: 12,
          label: "Medical Symptoms",
          description: "Separated by commas",
        },
      ],
      [{ name: "possibleTreatments", size: 12, label: "Possible Treatments" }],
    ],
  },
  "disease.possible-treatment-item": {
    mainField: "name",
    rows: [
      [
        { name: "name", size: 12, label: "Name" },
        { name: "description", size: 12, label: "Description" },
      ],
    ],
  },
  "disease.content-block": {
    mainField: "heading",
    rows: [
      [
        { name: "heading", size: 6, label: "Heading", description: "H2 only" },
        { name: "isHighlighted", size: 6, label: "Highlight" },
      ],
      [
        {
          name: "content",
          size: 12,
          label: "Content",
          description: "Ignore adding H2",
        },
      ],
    ],
  },
  "disease.faq-block": {
    mainField: "documentId",
    rows: [
      [
        {
          name: "beforeContent",
          size: 12,
          label: "Top Content",
          description: "Ignore adding H2",
        },
      ],
      [{ name: "faqs", size: 12, label: "FAQs" }],
      [
        {
          name: "afterContent",
          size: 12,
          label: "Bottom Content",
          description: "Ignore adding H2",
        },
      ],
    ],
  },
  "disease.faq-item": {
    mainField: "question",
    rows: [
      [
        { name: "question", size: 12, label: "Question" },
        { name: "answer", size: 12, label: "Answer" },
      ],
    ],
  },
  "disease.medicine-list": {
    mainField: "heading",
    rows: [
      [{ name: "heading", size: 12, label: "Heading", description: "H2 only" }],
      [
        {
          name: "beforeContent",
          size: 12,
          label: "Top Content",
          description: "Ignore adding H2",
        },
      ],
      [
        {
          name: "drugCodes",
          size: 12,
          label: "Drug Codes",
          description: "Separated by commas",
          placeholder: "101, 102, 103",
        },
      ],
      [
        {
          name: "afterContent",
          size: 12,
          label: "Bottom Content",
          description: "Ignore adding H2",
        },
      ],
    ],
  },
  "disease.references-block": {
    mainField: "documentId",
    rows: [
      [
        {
          name: "beforeContent",
          size: 12,
          label: "Top Content",
          description: "Ignore adding H2",
        },
      ],
      [{ name: "references", size: 12, label: "References" }],
      [
        {
          name: "afterContent",
          size: 12,
          label: "Bottom Content",
          description: "Ignore adding H2",
        },
      ],
    ],
  },
  "disease.reference-item": {
    mainField: "title",
    rows: [
      [
        { name: "title", size: 12, label: "Title" },
        { name: "url", size: 12, label: "URL" },
      ],
    ],
  },
  "disease.table-block": {
    mainField: "heading",
    rows: [
      [{ name: "heading", size: 12, label: "Heading", description: "H2 only" }],
      [
        {
          name: "beforeContent",
          size: 12,
          label: "Top Content",
          description: "Ignore adding H2",
        },
      ],
      [{ name: "table", size: 12, label: "Table" }],
      [
        {
          name: "afterContent",
          size: 12,
          label: "Bottom Content",
          description: "Ignore adding H2",
        },
      ],
    ],
  },
  "shared.table": {
    mainField: "documentId",
    rows: [
      [{ name: "header", size: 12, label: "Header" }],
      [{ name: "body", size: 12, label: "Body" }],
    ],
  },
  "shared.table-cell": {
    mainField: "value",
    rows: [[{ name: "value", size: 12, label: "Value" }]],
  },
  "shared.table-row": {
    mainField: "documentId",
    rows: [[{ name: "cells", size: 12, label: "Cells" }]],
  },
};

async function configureForms() {
  const contentManager = strapi.plugin("content-manager");

  for (const [uid, { mainField, rows }] of Object.entries(formConfigs)) {
    const isComponent = uid in strapi.components;
    const model = isComponent
      ? strapi.components[uid]
      : strapi.contentTypes[uid];
    const service = contentManager.service(
      isComponent ? "components" : "content-types",
    );
    const current = await service.findConfiguration(model);

    const metadatas = { ...current.metadatas };
    for (const { name, size, ...edit } of rows.flat()) {
      metadatas[name] = {
        ...metadatas[name],
        edit: {
          ...metadatas[name]?.edit,
          description: "",
          placeholder: "",
          ...edit,
        },
      };
    }

    // Fields added to the schema later stay on the form, below the configured rows.
    const configured = new Set(rows.flat().map(({ name }) => name));
    const newFieldRows = current.layouts.edit
      .map((row) => row.filter(({ name }) => !configured.has(name)))
      .filter((row) => row.length > 0);

    await service.updateConfiguration(model, {
      ...current,
      settings: { ...current.settings, mainField },
      metadatas,
      layouts: {
        ...current.layouts,
        edit: [
          ...rows.map((row) => row.map(({ name, size }) => ({ name, size }))),
          ...newFieldRows,
        ],
      },
    });
  }
}
