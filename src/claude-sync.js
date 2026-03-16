/**
 * Claude Metafields Sync
 *
 * Creates metaobject definitions, metaobject entries, and product metafield definitions
 * from claude-metafields.json
 *
 * Required scopes: write_metaobject_definitions, write_metaobjects, write_products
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

const OWNER_TYPE = 'PRODUCT';

const METAOBJECT_DEFINITION_CREATE = `
  mutation CreateMetaobjectDefinition($definition: MetaobjectDefinitionCreateInput!) {
    metaobjectDefinitionCreate(definition: $definition) {
      metaobjectDefinition {
        id
        type
        name
      }
      userErrors { field message code }
    }
  }
`;

const METAOBJECT_CREATE = `
  mutation CreateMetaobject($metaobject: MetaobjectCreateInput!) {
    metaobjectCreate(metaobject: $metaobject) {
      metaobject { id handle }
      userErrors { field message code }
    }
  }
`;

const METAOBJECT_DEFINITIONS_QUERY = `
  query GetMetaobjectDefinitions($first: Int!) {
    metaobjectDefinitions(first: $first) {
      nodes {
        id
        type
      }
    }
  }
`;

const METAFIELD_DEFINITION_CREATE = `
  mutation CreateMetafieldDefinition($definition: MetafieldDefinitionInput!) {
    metafieldDefinitionCreate(definition: $definition) {
      createdDefinition { id namespace key }
      userErrors { field message code }
    }
  }
`;

const TYPE_MAP = {
  number_integer: 'number_integer',
  number_decimal: 'number_decimal',
  boolean: 'boolean',
  single_line_text: 'single_line_text_field',
  metaobject_reference: 'metaobject_reference',
};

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

async function getExistingMetaobjectDefinitionIds(shop, token, types) {
  const data = await shopifyGraphQL(shop, token, METAOBJECT_DEFINITIONS_QUERY, {
    first: 250,
  });
  const nodes = data.metaobjectDefinitions?.nodes || [];
  const typeToId = {};
  for (const node of nodes) {
    const baseType = node.type?.split('--').pop() || node.type;
    if (types.includes(node.type) || types.includes(baseType)) {
      typeToId[baseType] = node.id;
    }
  }
  return typeToId;
}

async function createMetaobjectDefinitions(shop, token, definitions) {
  const types = definitions.map((d) => d.type);
  let typeToId = await getExistingMetaobjectDefinitionIds(shop, token, types);

  for (const def of definitions) {
    if (typeToId[def.type]) {
      console.log(`  (exists) ${def.type}`);
      continue;
    }
    const definition = {
      type: def.type,
      name: def.name,
      fieldDefinitions: [
        { key: 'label', name: 'Label', type: 'single_line_text_field' },
      ],
    };

    const data = await shopifyGraphQL(shop, token, METAOBJECT_DEFINITION_CREATE, {
      definition,
    });

    const result = data.metaobjectDefinitionCreate;
    if (result.userErrors?.length) {
      console.error(`✗ Metaobject definition ${def.type}:`, result.userErrors[0].message);
      continue;
    }

    typeToId[def.type] = result.metaobjectDefinition.id;
    console.log(`✓ Metaobject definition: ${def.type} (${def.name})`);
  }

  return typeToId;
}

async function createMetaobjectEntries(shop, token, definitions) {
  for (const def of definitions) {
    for (const entry of def.entries) {
      const metaobject = {
        type: def.type,
        handle: entry.handle,
        fields: [
          { key: 'label', value: entry.label },
        ],
      };

      const data = await shopifyGraphQL(shop, token, METAOBJECT_CREATE, {
        metaobject,
      });

      const result = data.metaobjectCreate;
      if (result.userErrors?.length) {
        console.error(`✗ Metaobject ${def.type}/${entry.handle}:`, result.userErrors[0].message);
      } else {
        console.log(`  ✓ Entry: ${entry.handle} (${entry.label})`);
      }
    }
  }
}

async function createMetafieldDefinitions(shop, token, metafieldDefs, typeToId) {
  const allFields = metafieldDefs.flatMap((g) => g.fields);

  for (const field of allFields) {
    const shopifyType = TYPE_MAP[field.type] ?? 'single_line_text_field';

    const definition = {
      namespace: field.namespace,
      key: field.key,
      name: field.name,
      type: shopifyType,
      ownerType: OWNER_TYPE,
      description: field.note || '',
      ...(field.filterable && { useAsCollectionCondition: true }),
    };

    if (field.type === 'metaobject_reference' && field.metaobject_type && typeToId[field.metaobject_type]) {
      definition.validations = [
        { name: 'metaobject_definition_id', value: typeToId[field.metaobject_type] },
      ];
    } else if (field.type === 'number_decimal' && field.key === 'weight_kg') {
      definition.validations = [
        { name: 'min', value: '3' },
        { name: 'max', value: '15' },
      ];
    }

    try {
      const data = await shopifyGraphQL(shop, token, METAFIELD_DEFINITION_CREATE, {
        definition,
      });

      const result = data.metafieldDefinitionCreate;
      if (result.userErrors?.length) {
        console.error(`✗ ${field.namespace}.${field.key}:`, result.userErrors[0].message);
      } else {
        console.log(`✓ Metafield: ${field.namespace}.${field.key} (${shopifyType})`);
      }
    } catch (err) {
      console.error(`✗ ${field.namespace}.${field.key}:`, err.message);
    }
  }
}

async function main() {
  const shop = process.env.SHOPIFY_SHOP;
  const token = process.env.SHOPIFY_ACCESS_TOKEN;

  if (!shop || !token) {
    console.error('Missing env: SHOPIFY_SHOP and SHOPIFY_ACCESS_TOKEN required');
    process.exit(1);
  }

  const configPath = join(__dirname, '..', 'claude-metafields.json');
  const config = JSON.parse(readFileSync(configPath, 'utf-8'));

  console.log('\n--- Metaobject Definitions ---');
  const typeToId = await createMetaobjectDefinitions(shop, token, config.metaobject_definitions);

  console.log('\n--- Metaobject Entries ---');
  try {
    await createMetaobjectEntries(shop, token, config.metaobject_definitions);
  } catch (err) {
    console.error('Metaobject entries failed (add read_metaobjects, write_metaobjects scopes):', err.message);
  }

  console.log('\n--- Metafield Definitions ---');
  await createMetafieldDefinitions(shop, token, config.metafield_definitions, typeToId);

  console.log('\nDone.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
