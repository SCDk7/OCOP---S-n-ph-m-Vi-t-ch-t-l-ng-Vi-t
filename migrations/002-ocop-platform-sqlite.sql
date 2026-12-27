-- ============================================================================
-- OCOP SALES NATIONWIDE PLATFORM — SQLITE SCHEMA (Migration 002)
-- Extends existing .private-data/commerce.sqlite with all 29 normalized tables.
-- ============================================================================
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  password_hash TEXT NOT NULL,
  account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active','pending','suspended','deleted')),
  email_verified_at TEXT,
  phone_verified_at TEXT,
  mfa_enabled INTEGER NOT NULL DEFAULT 0,
  mfa_secret_encrypted TEXT,
  last_login_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_verified_phone ON users(phone) WHERE phone IS NOT NULL AND phone_verified_at IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY NOT NULL,
  code TEXT NOT NULL UNIQUE CHECK (code IN ('customer','seller','super_admin','content_admin','seller_moderator','customer_support','analyst')),
  name TEXT NOT NULL,
  description TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS permissions (
  id TEXT PRIMARY KEY NOT NULL,
  code TEXT NOT NULL UNIQUE,
  module TEXT NOT NULL,
  description TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id TEXT NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS seller_organizations (
  id TEXT PRIMARY KEY NOT NULL,
  seller_code TEXT NOT NULL UNIQUE,
  organization_name TEXT NOT NULL,
  business_type TEXT NOT NULL CHECK (business_type IN ('cooperative','household_business','enterprise','craft_village','distributor')),
  representative_name TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  contact_phone TEXT NOT NULL,
  address_detail TEXT NOT NULL,
  province_code TEXT NOT NULL,
  tax_or_registration_code TEXT,
  verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending','approved','rejected','suspended')),
  reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TEXT,
  rejection_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS seller_stores (
  id TEXT PRIMARY KEY NOT NULL,
  seller_org_id TEXT NOT NULL REFERENCES seller_organizations(id) ON DELETE CASCADE,
  store_code TEXT NOT NULL UNIQUE,
  store_name TEXT NOT NULL,
  province_code TEXT NOT NULL,
  address_detail TEXT NOT NULL,
  hotline TEXT,
  opening_hours TEXT,
  store_status TEXT NOT NULL DEFAULT 'pending' CHECK (store_status IN ('pending','active','suspended','closed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_roles (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  scope_type TEXT NOT NULL DEFAULT 'platform' CHECK (scope_type IN ('platform','seller_organization','store')),
  scope_id TEXT,
  granted_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_roles_unique ON user_roles(user_id, role_id, scope_type, COALESCE(scope_id, ''));

CREATE TABLE IF NOT EXISTS seller_members (
  id TEXT PRIMARY KEY NOT NULL,
  seller_org_id TEXT NOT NULL REFERENCES seller_organizations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  store_id TEXT REFERENCES seller_stores(id) ON DELETE SET NULL,
  member_role TEXT NOT NULL DEFAULT 'staff' CHECK (member_role IN ('owner','manager','staff')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','invited','revoked')),
  created_at TEXT NOT NULL,
  UNIQUE (seller_org_id, user_id)
);

CREATE TABLE IF NOT EXISTS seller_documents (
  id TEXT PRIMARY KEY NOT NULL,
  seller_org_id TEXT NOT NULL REFERENCES seller_organizations(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL CHECK (document_type IN ('business_license','ocop_certificate','food_safety','tax_registration','other')),
  private_storage_key TEXT NOT NULL,
  file_sha256 TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  uploaded_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending','approved','rejected')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS seller_verification_history (
  id TEXT PRIMARY KEY NOT NULL,
  seller_org_id TEXT NOT NULL REFERENCES seller_organizations(id) ON DELETE CASCADE,
  previous_status TEXT,
  new_status TEXT NOT NULL,
  actor_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS customer_profiles (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  customer_code TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  preferred_province_code TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS customer_addresses (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  province_code TEXT NOT NULL,
  district_code TEXT,
  ward_code TEXT,
  address_detail TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS customer_consents (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  consent_type TEXT NOT NULL CHECK (consent_type IN ('terms','privacy','marketing','order_notifications')),
  granted INTEGER NOT NULL,
  policy_version TEXT NOT NULL,
  granted_at TEXT NOT NULL,
  UNIQUE (user_id, consent_type)
);

CREATE TABLE IF NOT EXISTS customer_preferences (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  language TEXT NOT NULL DEFAULT 'vi' CHECK (language IN ('vi','en','zh','ko','ja')),
  currency TEXT NOT NULL DEFAULT 'VND',
  preferred_categories TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS product_categories (
  id TEXT PRIMARY KEY NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  name_vi TEXT NOT NULL,
  name_en TEXT NOT NULL,
  display_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY NOT NULL,
  product_code TEXT NOT NULL UNIQUE,
  seller_org_id TEXT REFERENCES seller_organizations(id) ON DELETE SET NULL,
  store_id TEXT REFERENCES seller_stores(id) ON DELETE SET NULL,
  category_id TEXT REFERENCES product_categories(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  name_en TEXT,
  province_code TEXT NOT NULL,
  province_name TEXT NOT NULL,
  macro_region TEXT,
  price INTEGER NOT NULL CHECK (price > 0),
  price_min INTEGER,
  price_max INTEGER,
  price_is_reference INTEGER NOT NULL DEFAULT 1,
  packaging TEXT,
  stars INTEGER CHECK (stars BETWEEN 1 AND 5),
  description TEXT,
  description_en TEXT,
  publication_status TEXT NOT NULL DEFAULT 'published' CHECK (publication_status IN ('draft','pending_approval','published','rejected','archived')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_products_province ON products(province_code);
CREATE INDEX IF NOT EXISTS idx_products_seller ON products(seller_org_id);
CREATE INDEX IF NOT EXISTS idx_products_status ON products(publication_status);

CREATE TABLE IF NOT EXISTS product_media (
  id TEXT PRIMARY KEY NOT NULL,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  media_type TEXT NOT NULL CHECK (media_type IN ('image','video')),
  src TEXT NOT NULL,
  poster TEXT,
  alt_text TEXT,
  caption TEXT,
  media_kind TEXT NOT NULL DEFAULT 'product',
  source_attribution TEXT,
  rights_status TEXT NOT NULL DEFAULT 'pending_review' CHECK (rights_status IN ('verified','pending_review')),
  is_primary INTEGER NOT NULL DEFAULT 0,
  display_order INTEGER NOT NULL DEFAULT 0,
  published INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_product_media_product ON product_media(product_id, display_order);

CREATE TABLE IF NOT EXISTS product_inventory (
  product_id INTEGER PRIMARY KEY NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  stock_quantity INTEGER CHECK (stock_quantity >= 0),
  reserved_quantity INTEGER NOT NULL DEFAULT 0 CHECK (reserved_quantity >= 0),
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS product_certifications (
  id TEXT PRIMARY KEY NOT NULL,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  product_name_record TEXT NOT NULL,
  producer_name TEXT,
  province_code TEXT NOT NULL,
  scope_level TEXT NOT NULL DEFAULT 'local_province' CHECK (scope_level IN ('local_province','national_registry')),
  star_rating INTEGER NOT NULL CHECK (star_rating BETWEEN 3 AND 5),
  score INTEGER,
  certificate_number TEXT,
  issuing_authority TEXT,
  issue_date TEXT,
  expiry_date TEXT,
  source_reference TEXT NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified','verified','expired','revoked')),
  verified_at TEXT,
  verified_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS product_moderation_history (
  id TEXT PRIMARY KEY NOT NULL,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  previous_status TEXT,
  new_status TEXT NOT NULL,
  moderator_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY NOT NULL,
  order_code TEXT NOT NULL UNIQUE,
  customer_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  seller_org_id TEXT REFERENCES seller_organizations(id) ON DELETE SET NULL,
  recipient_name TEXT NOT NULL,
  recipient_phone TEXT NOT NULL,
  province_code TEXT NOT NULL,
  shipping_address TEXT NOT NULL,
  subtotal INTEGER NOT NULL CHECK (subtotal >= 0),
  discount_amount INTEGER NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  shipping_fee INTEGER NOT NULL DEFAULT 0 CHECK (shipping_fee >= 0),
  total_amount INTEGER NOT NULL CHECK (total_amount >= 0),
  order_status TEXT NOT NULL DEFAULT 'pending_confirmation' CHECK (order_status IN ('pending_confirmation','confirmed','shipped','completed','cancelled')),
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid','pending_verification','paid','refunded')),
  idempotency_key TEXT UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_seller ON orders(seller_org_id, created_at);

CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  product_code_snapshot TEXT NOT NULL,
  product_name_snapshot TEXT NOT NULL,
  unit_price_snapshot INTEGER NOT NULL CHECK (unit_price_snapshot > 0),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  line_total INTEGER NOT NULL CHECK (line_total > 0)
);

CREATE TABLE IF NOT EXISTS order_status_history (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  previous_status TEXT,
  new_status TEXT NOT NULL,
  actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payment_transactions (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('vietqr','momo','cod','bank_transfer')),
  provider_transaction_ref TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  status TEXT NOT NULL CHECK (status IN ('initiated','succeeded','failed','refunded')),
  recorded_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS product_reviews (
  id TEXT PRIMARY KEY NOT NULL,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_id TEXT REFERENCES orders(id) ON DELETE SET NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL,
  moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('pending','approved','rejected','hidden')),
  moderated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  moderated_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id TEXT PRIMARY KEY NOT NULL,
  actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  scope_type TEXT,
  scope_id TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  ip_address TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON admin_audit_logs(actor_user_id, created_at);

CREATE TABLE IF NOT EXISTS user_sessions (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  user_agent TEXT,
  ip_address TEXT,
  mfa_verified INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS security_events (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info','warning','critical')),
  ip_address TEXT,
  details TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
