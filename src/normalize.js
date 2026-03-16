/**
 * Converts raw product JSON to normalized format with:
 * - English keys (on_ prefix for metafields)
 * - Excludes Shopify default fields (title, meta_title, description, subtitle)
 * - Maps Turkish technical_specs keys to English
 */

import { readFileSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));

const SHOPIFY_DEFAULT_FIELDS = ['title', 'meta_title', 'description', 'subtitle'];

const TECHNICAL_SPECS_MAP = {
  urun_agirligi: 'product_weight',
  koli_olcusu: 'package_dimensions',
  maks_tasima: 'max_capacity',
  on_tekerlek: 'front_wheel',
  emniyet_kemeri: 'safety_belt',
  garanti: 'warranty',
  sertifikalar: 'certifications',
};

function normalizeTechnicalSpecs(specs) {
  if (!specs || typeof specs !== 'object') return specs;
  const normalized = {};
  for (const [key, value] of Object.entries(specs)) {
    const enKey = TECHNICAL_SPECS_MAP[key] ?? key;
    normalized[enKey] = value;
  }
  return normalized;
}

function normalizeProductData(raw) {
  const result = {};

  for (const [key, value] of Object.entries(raw)) {
    if (SHOPIFY_DEFAULT_FIELDS.includes(key)) continue;

    const onKey = key.startsWith('on_') ? key : `on_${key}`;

    if (key === 'technical_specs') {
      result[onKey] = normalizeTechnicalSpecs(value);
    } else if (Array.isArray(value) || typeof value === 'string') {
      result[onKey] = value;
    } else {
      result[onKey] = value;
    }
  }

  return result;
}

function main() {
  const inputPath = process.argv[2] || join(__dirname, '..', 'product-detail-part1-core.json');
  const outputPath = process.argv[3] || join(__dirname, '..', 'product-detail-normalized.json');

  const raw = JSON.parse(readFileSync(inputPath, 'utf-8'));
  const normalized = normalizeProductData(raw);

  writeFileSync(outputPath, JSON.stringify(normalized, null, 2), 'utf-8');
  console.log(`Normalized output written to: ${outputPath}`);
}

main();
