# OCOP SALES NATIONWIDE — DATABASE ARCHITECTURE, RBAC, API & RUNBOOK

## 1. Kiến trúc & Phương án tích hợp ít thay đổi nhất
- **Hiện trạng dự án:** Sử dụng Node.js 24 (`node:sqlite`) lưu trữ giao dịch tại `.private-data/commerce.sqlite` (với `migrations/001-idempotency.sql`) và catalog 252 sản phẩm trong `data.js`.
- **Chiến lược tích hợp không tạo database rời rạc:**
  - Mở rộng trực tiếp `.private-data/commerce.sqlite` bằng [migrations/002-ocop-platform-sqlite.sql](migrations/002-ocop-platform-sqlite.sql) (29 bảng quan hệ chuẩn hóa, bật `PRAGMA foreign_keys = ON`) để chạy thực tế ngay trong workspace mà không phá vỡ `account-store.js`, `sales-store.js`, giỏ hàng, bản đồ hay chatbot.
  - Cung cấp song song bản DDL chuẩn sản xuất cho **PostgreSQL** tại [migrations/002-ocop-platform-postgres.sql](migrations/002-ocop-platform-postgres.sql) (`UUID`, `TIMESTAMPTZ`, `JSONB`, partial unique index cho số điện thoại đã xác thực) và kịch bản rollback [migrations/002-ocop-platform-rollback.sql](migrations/002-ocop-platform-rollback.sql).

## 2. Sơ đồ quan hệ thực thể (ERD)

```mermaid
erDiagram
    users ||--o{ user_roles : has
    roles ||--o{ user_roles : assigned_as
    roles ||--o{ role_permissions : grants
    permissions ||--o{ role_permissions : granted_to
    users ||--o| customer_profiles : owns
    users ||--o{ customer_addresses : has
    users ||--o{ customer_consents : records
    users ||--o| customer_preferences : sets
    users ||--o{ user_sessions : authenticates
    users ||--o{ password_reset_tokens : resets
    users ||--o{ security_events : logs
    users ||--o{ admin_audit_logs : performs

    seller_organizations ||--o{ seller_members : employs
    users ||--o{ seller_members : participates
    seller_organizations ||--o{ seller_stores : operates
    seller_organizations ||--o{ seller_documents : submits
    seller_organizations ||--o{ seller_verification_history : tracks

    seller_organizations ||--o{ products : sells
    seller_stores ||--o{ products : stocks
    product_categories ||--o{ products : classifies
    products ||--o{ product_media : displays
    products ||--o| product_inventory : tracks
    products ||--o{ product_certifications : verifies
    products ||--o{ product_moderation_history : audits

    users ||--o{ orders : places
    seller_organizations ||--o{ orders : fulfills
    orders ||--o{ order_items : contains
    products ||--o{ order_items : referenced_in
    orders ||--o{ order_status_history : logs
    orders ||--o{ payment_transactions : settles
    products ||--o{ product_reviews : receives
    users ||--o{ product_reviews : writes
```

## 3. Danh sách 29 bảng quan hệ
- **Tài khoản (1):** `users`
- **Phân quyền RBAC (4):** `roles`, `permissions`, `role_permissions`, `user_roles`
- **Hồ sơ khách hàng (4):** `customer_profiles`, `customer_addresses`, `customer_consents`, `customer_preferences`
- **Hồ sơ người bán (5):** `seller_organizations`, `seller_members`, `seller_stores`, `seller_documents` *(private storage key, không URL công khai)*, `seller_verification_history`
- **Sản phẩm & Chứng nhận (6):** `product_categories`, `products`, `product_media`, `product_inventory`, `product_certifications` *(25 hồ sơ Đồng Nai gắn rõ `scope_level = 'local_province'`)*, `product_moderation_history`
- **Đơn hàng & Đánh giá (5):** `orders`, `order_items` *(lưu `unit_price_snapshot` tại thời điểm đặt)*, `order_status_history`, `payment_transactions` *(chỉ lưu `provider_transaction_ref`, cấm số thẻ/CVV)*, `product_reviews`
- **Quản trị & Bảo mật (4):** `admin_audit_logs`, `user_sessions` *(chỉ lưu `token_hash`)*, `password_reset_tokens` *(thu hồi mọi phiên cũ khi đặt lại)*, `security_events`

## 4. Ma trận phân quyền RBAC

| Vai trò | Phạm vi | Quyền được cấp |
|---|---|---|
| `customer` | Cá nhân | `customer:self`, `order:create`, `review:create`, `seller:register` |
| `seller` | Tổ chức / Cửa hàng được phân công | `seller:manage_own` (quản lý cửa hàng, sản phẩm, media, đơn hàng thuộc đúng tổ chức; tổ chức `pending` không được đăng sản phẩm `published`) |
| `content_admin` | Toàn nền tảng | `product:moderate`, `media:manage_all`, `review:moderate` |
| `seller_moderator` | Toàn nền tảng | `seller:moderate`, `certification:verify`, `product:moderate` |
| `customer_support` | Toàn nền tảng | `support:orders_read`, `review:moderate` |
| `analyst` | Toàn nền tảng (chỉ đọc) | `analytics:read` |
| `super_admin` | Toàn nền tảng (bắt buộc MFA) | Toàn bộ quyền (`admin:platform_all`, `audit:read`, phân quyền, quản trị toàn quốc) |

## 5. Quy trình tạo Super Admin ban đầu (Bootstrap bảo mật)
Không hardcode tài khoản hay mật khẩu mặc định trong mã nguồn. Chạy một lần duy nhất qua CLI với biến môi trường:

```powershell
$env:OCOP_BOOTSTRAP_EMAIL="superadmin@yourdomain.vn"
$env:OCOP_BOOTSTRAP_PASSWORD="YourStrongPassword!2026"
node scripts/bootstrap-super-admin.cjs
```
- Hệ thống yêu cầu mật khẩu tối thiểu 12 ký tự, băm bằng `scrypt` + salt ngẫu nhiên, sinh mã MFA riêng (chỉ hiển thị 1 lần), ghi nhận `SUPER_ADMIN_BOOTSTRAPPED` vào `admin_audit_logs`, và từ chối chạy lại nếu đã có `super_admin`.

## 6. Tài liệu API Backend (`/api/v2/*` — [db/platform-api-router.js](db/platform-api-router.js))
Mọi route được bảo vệ đều đọc danh tính `req.actor.userId` từ Bearer session token hash trên máy chủ, tuyệt đối không tin `user_id`, `seller_id` hay `role` do client gửi.

- **Auth:** `POST /api/v2/auth/register`, `POST /api/v2/auth/login`, `POST /api/v2/auth/logout`, `GET /api/v2/auth/me`, `POST /api/v2/auth/password-reset/request`, `POST /api/v2/auth/password-reset/confirm`
- **Customer:** `GET /api/v2/customer/profile`, `POST /api/v2/customer/addresses`
- **Seller:** `POST /api/v2/sellers/register`, `GET /api/v2/sellers/:orgId/dashboard`, `POST /api/v2/sellers/:orgId/stores`, `POST /api/v2/sellers/:orgId/products`
- **Media:** `POST /api/v2/products/:productId/media` *(song song với `/api/product-media` và `/api/admin/product-media/*`)*
- **Moderation & Certifications:** `PATCH /api/v2/admin/sellers/:orgId/verify`, `PATCH /api/v2/admin/products/:productId/moderate`, `PATCH /api/v2/admin/certifications/:certId/verify`
- **Orders & Reviews:** `POST /api/v2/orders`, `POST /api/v2/products/:productId/reviews`, `PATCH /api/v2/admin/reviews/:reviewId/moderate`
- **Admin & Analytics:** `GET /api/v2/admin/audit-logs`, `GET /api/v2/admin/analytics`

## 7. Kế hoạch Backup, Migration & Rollback
1. **Backup trước migration:** Script `node scripts/migrate-catalog-to-db.cjs` tự động sao lưu `.private-data/commerce.sqlite` sang `.private-data/backups/commerce-<timestamp>.sqlite.bak` trước khi ghi. Trên PostgreSQL, chạy `pg_dump --format=custom --file=ocop_pre_002.dump "$DATABASE_URL"`.
2. **Migration catalog 252 sản phẩm:** Chạy `node scripts/migrate-catalog-to-db.cjs` (idempotent, đối chiếu chính xác số lượng 252, từng `id`, `name`, `price`, `stars`, `province_name`, ảnh chính và 25 hồ sơ địa phương Đồng Nai).
3. **Rollback an toàn:**
   - SQLite: Dừng server và khôi phục bản `.private-data/backups/commerce-<timestamp>.sqlite.bak`, hoặc chạy [migrations/002-ocop-platform-rollback.sql](migrations/002-ocop-platform-rollback.sql).
   - PostgreSQL: Chạy `psql "$DATABASE_URL" -f migrations/002-ocop-platform-rollback.sql` hoặc `pg_restore` từ bản dump trước migration.
