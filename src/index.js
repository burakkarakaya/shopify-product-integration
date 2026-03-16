/**
 * Shopify Metafield Definition Creator
 *
 * Creates metafield definitions from product-detail-schema.json
 * Uses "on_" prefix for filterable metafields (on_technical_specs, on_features_list, etc.)
 *
 * Required env: SHOPIFY_SHOP, SHOPIFY_ACCESS_TOKEN
 */

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));

try {
  const { config } = await import('dotenv');
  config({ path: join(__dirname, '..', '.env') });
} catch {
  /* dotenv optional */
}

const NAMESPACE = 'custom';
const OWNER_TYPE = 'PRODUCT';

const CREATE_MUTATION = `
  mutation CreateMetafieldDefinition($definition: MetafieldDefinitionInput!) {
    metafieldDefinitionCreate(definition: $definition) {
      createdDefinition {
        id
        name
        namespace
        key
      }
      userErrors {
        field
        message
        code
      }
    }
  }
`;

const PRODUCT_BY_HANDLE_QUERY = `
  query GetProductByHandle($handle: String!) {
    productByHandle(handle: $handle) {
      id
      metafields(first: 100) {
        nodes {
          id
          namespace
          key
        }
      }
    }
  }
`;

const PRODUCT_BY_ID_QUERY = `
  query GetProduct($id: ID!) {
    product(id: $id) {
      id
      metafields(first: 100) {
        nodes {
          id
          namespace
          key
        }
      }
    }
  }
`;

const METAFIELDS_DELETE_MUTATION = `
  mutation MetafieldsDelete($metafields: [MetafieldIdentifierInput!]!) {
    metafieldsDelete(metafields: $metafields) {
      deletedMetafields {
        key
        namespace
        ownerId
      }
      userErrors {
        field
        message
      }
    }
  }
`;

async function shopifyGraphQL(shop, token, query, variables = {}) {
  const url = `https://${shop}/admin/api/2024-10/graphql.json`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Access-Token': token,
    },
    body: JSON.stringify({ query, variables }),
  });

  if (!res.ok) {
    throw new Error(`Shopify API error: ${res.status} ${res.statusText}`);
  }

  const json = await res.json();
  if (json.errors) {
    throw new Error(`GraphQL errors: ${JSON.stringify(json.errors)}`);
  }
  return json.data;
}

function getMetafieldType(value) {
  if (Array.isArray(value)) return 'list.single_line_text_field';
  if (typeof value === 'object' && value !== null) return 'json';
  if (typeof value === 'string') return 'single_line_text_field';
  return 'single_line_text_field';
}

async function createDefinition(shop, token, def) {
  const definition = {
    namespace: NAMESPACE,
    key: def.key,
    name: def.name,
    type: def.type,
    description: def.description || '',
    ownerType: OWNER_TYPE,
    ...(def.useAsCollectionCondition && { useAsCollectionCondition: true }),
  };

  const data = await shopifyGraphQL(shop, token, CREATE_MUTATION, {
    definition,
  });

  const result = data.metafieldDefinitionCreate;
  if (result.userErrors?.length) {
    throw new Error(
      `Failed to create ${def.key}: ${result.userErrors.map((e) => e.message).join(', ')}`
    );
  }
  return result.createdDefinition;
}

async function createDefinitions(shop, token, definitions) {
  const results = [];
  for (const def of definitions) {
    try {
      const created = await createDefinition(shop, token, def);
      results.push({ success: true, ...created });
      console.log(`✓ Created: ${def.key} (${def.type})`);
    } catch (err) {
      results.push({ success: false, key: def.key, error: err.message });
      console.error(`✗ ${def.key}: ${err.message}`);
    }
  }
  return results;
}

async function createFromSchema(shop, token, schemaPath) {
  const schema = JSON.parse(readFileSync(schemaPath, 'utf-8'));
  const metafields = schema.metafields || schema;
  return createDefinitions(shop, token, metafields);
}

async function createFromNormalizedJson(shop, token, jsonPath) {
  const data = JSON.parse(readFileSync(jsonPath, 'utf-8'));
  const schemaPath = join(__dirname, '..', 'product-detail-schema.json');
  const schema = JSON.parse(readFileSync(schemaPath, 'utf-8'));

  const definitions = [];
  for (const [key, value] of Object.entries(data)) {
    const existing = schema.metafields?.find((m) => m.key === key);
    if (existing) {
      definitions.push(existing);
    } else {
      definitions.push({
        key,
        name: key.replace(/^on_/, '').replace(/_/g, ' '),
        type: getMetafieldType(value),
        description: `Auto-generated from ${key}`,
        useAsCollectionCondition: Array.isArray(value),
      });
    }
  }

  return createDefinitions(shop, token, definitions);
}

async function getProductMetafields(shop, token, productIdOrHandle) {
  const isGid = String(productIdOrHandle).startsWith('gid://') || !isNaN(Number(productIdOrHandle));
  const query = isGid ? PRODUCT_BY_ID_QUERY : PRODUCT_BY_HANDLE_QUERY;
  const variables = isGid
    ? { id: productIdOrHandle.startsWith('gid://') ? productIdOrHandle : `gid://shopify/Product/${productIdOrHandle}` }
    : { handle: productIdOrHandle };

  const data = await shopifyGraphQL(shop, token, query, variables);
  const product = data.productByHandle || data.product;
  if (!product) {
    throw new Error(`Product not found: ${productIdOrHandle}`);
  }
  return product;
}

async function deleteProductMetafields(shop, token, productIdOrHandle, keysOnly = false) {
  const product = await getProductMetafields(shop, token, productIdOrHandle);
  const ownerId = product.id;

  let metafieldsToDelete;
  if (keysOnly) {
    const schema = JSON.parse(readFileSync(join(__dirname, '..', 'product-detail-schema.json'), 'utf-8'));
    const keys = (schema.metafields || schema).map((m) => m.key);
    metafieldsToDelete = keys.map((key) => ({
      ownerId,
      namespace: NAMESPACE,
      key,
    }));
  } else {
    metafieldsToDelete = (product.metafields?.nodes || []).map((m) => ({
      ownerId,
      namespace: m.namespace,
      key: m.key,
    }));
  }

  if (metafieldsToDelete.length === 0) {
    console.log('No metafields to delete.');
    return [];
  }

  const data = await shopifyGraphQL(shop, token, METAFIELDS_DELETE_MUTATION, {
    metafields: metafieldsToDelete,
  });

  const result = data.metafieldsDelete;
  if (result.userErrors?.length) {
    throw new Error(result.userErrors.map((e) => e.message).join(', '));
  }

  const deleted = result.deletedMetafields?.filter(Boolean) || [];
  deleted.forEach((m) => console.log(`✓ Deleted: ${m.namespace}.${m.key}`));
  return deleted;
}

async function main() {
  const shop = process.env.SHOPIFY_SHOP;
  const token = process.env.SHOPIFY_ACCESS_TOKEN;

  if (!shop || !token) {
    console.error('Missing env: SHOPIFY_SHOP and SHOPIFY_ACCESS_TOKEN required');
    console.error('Example: SHOPIFY_SHOP=your-store.myshopify.com SHOPIFY_ACCESS_TOKEN=shpat_xxx node src/index.js create');
    process.exit(1);
  }

  const cmd = process.argv[2] || 'create';
  const schemaPath = join(__dirname, '..', 'product-detail-schema.json');
  const jsonPath = join(__dirname, '..', 'product-detail-normalized.json');

  try {
    if (cmd === 'delete-metafields') {
      const productIdOrHandle = process.argv[3];
      const deleteAll = process.argv.includes('--all');
      if (!productIdOrHandle) {
        console.error('Usage: node src/index.js delete-metafields <productId|handle> [--all]');
        console.error('  --all  Delete all metafields (default: only custom.on_* from schema)');
        process.exit(1);
      }
      await deleteProductMetafields(shop, token, productIdOrHandle, !deleteAll);
    } else if (cmd === 'create-from-json') {
      await createFromNormalizedJson(shop, token, jsonPath);
    } else {
      await createFromSchema(shop, token, schemaPath);
    }
    console.log('\nDone.');
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

main();
