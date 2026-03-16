# Shopify Metafield Sync

JSON şemasından Shopify metafield tanımlarını otomatik oluşturan Node.js uygulaması. Manuel Admin Panel işlemi gerektirmez.

## Özellikler

- **on_** öneki: Filtreleme ve arama için `on_technical_specs`, `on_features_list` vb.
- **İngilizce anahtarlar**: `urun_agirligi` → `product_weight`
- **Shopify varsayılan alanları hariç**: title, meta_title, description, subtitle dahil edilmez
- **Collection condition**: List tipi metafield'lar otomatik koleksiyon filtrelemesinde kullanılabilir

## Kurulum

```bash
npm install
```

## Yapılandırma

### Access Token Alma (Client Credentials)

`token.txt` içindeki bilgilerle access token alın:

```bash
curl -X POST "https://YOUR-STORE.myshopify.com/admin/oauth/access_token" \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "grant_type=client_credentials" \
  -d "client_id=YOUR_CLIENT_ID" \
  -d "client_secret=YOUR_CLIENT_SECRET"
```

Yanıtta `access_token` alanı 24 saat geçerli token döner.

### .env Dosyası

`.env` oluşturun:

```
SHOPIFY_SHOP=burak-dev-store.myshopify.com
SHOPIFY_ACCESS_TOKEN=<curl ile aldığınız access_token>
```

> **Not:** Client credentials token 24 saat sonra sona erer; yeniden curl ile token almanız gerekir.

## Kullanım

### 1. JSON'u normalize et (Türkçe → İngilizce)

```bash
npm run normalize
# veya
node src/normalize.js product-detail-part1-core.json product-detail-normalized.json
```

### 2. Metafield tanımlarını oluştur

```bash
# Schema'dan (product-detail-schema.json)
npm run create-metafields

# veya normalize edilmiş JSON'dan
npm run create-from-json
```

### 3. Claude Metaobject + Metafield (claude-metafields.json)

Bebek arabası filtreleme için metaobject ve metafield yapıları:

```bash
npm run claude-sync
```

**Gerekli scopes:** `write_metaobject_definitions`, `write_metaobjects`, `read_metaobjects`, `write_products`

**Oluşturulan yapılar:**
- **Metaobject definitions:** stroller_brake_type, stroller_fabric_type, stroller_handle_material, stroller_basket_size, stroller_bumper_bar_material
- **Metaobject entries:** Her tanım için seçenekler (Tek nokta, Çift nokta, Deri, Eko deri vb.)
- **Product metafields:** specs.*, safety.*, wheels.*, comfort.*, includes.* (number, boolean, metaobject_reference)

## Dosya Yapısı

| Dosya | Açıklama |
|-------|----------|
| `product-detail-part1-core.json` | Ham ürün verisi (Türkçe anahtarlar) |
| `product-detail-schema.json` | Metafield şeması (key, type, description) |
| `product-detail-normalized.json` | İngilizce anahtarlı, on_ önekli çıktı |
| `claude-metafields.json` | Metaobject + metafield tanımları (bebek arabası filtreleme) |

## Oluşturulan Metafield'lar

| Key | Type | Filtreleme |
|-----|------|------------|
| `on_technical_specs` | json | - |
| `on_features_list` | list.single_line_text_field | ✓ |
| `on_badges` | list.single_line_text_field | ✓ |
| `on_trust_badges` | list.single_line_text_field | - |
| `on_quick_tags` | list.single_line_text_field | ✓ |
| `on_colors` | list.single_line_text_field | ✓ |
| `on_brand` | single_line_text_field | ✓ |

Namespace: `custom`, Owner: `PRODUCT`
