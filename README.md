# Liquor Mart Inventory & Daily Audit

Starter implementation for a single-location liquor mart.

## Stack
- Frontend: React + Vite
- Backend: Java 17+, Spring Boot 3, Spring Data JPA
- Database: PostgreSQL

## Important business rules
- TYP is the number of bottles in one case.
- Stock is stored in bottle units internally; UI accepts cases + loose bottles.
- Daily physical closing stock is entered by product.
- Sales quantity = opening bottles + received bottles - closing bottles.
- All stock reduction is currently treated as sales, per the shop's current process.
- Sales value = sales quantity × effective MRP per bottle.
- Closing Balance (C.B) = sum of closing bottles × effective MRP per bottle.
- Payment modes: cash, UPI, card.
- Miscellaneous expenses are recorded separately and allocated to a payment mode.
- Products appear in the daily register when opening stock, receipts, or closing stock exist.
- Historical MRP must be retained for historical reports.

## Run locally

### Database
Create a PostgreSQL database named `liquor_mart`, then run:
`database/schema.sql`

### Backend
From `backend/`:
1. Set environment variables `DB_URL`, `DB_USERNAME`, `DB_PASSWORD`.
2. Run `mvn spring-boot:run`.

Default DB URL: `jdbc:postgresql://localhost:5432/liquor_mart`

### Frontend
From `frontend/`:
1. `npm install`
2. `npm run dev`

Set `VITE_API_BASE_URL` if backend is not at `http://localhost:8080`.

## Before production
This is a development starter, not a deployed or production-certified system. Add HTTPS, backups, role-based authorization, audit logging, validation, tests, and deployment configuration. Verify all pricing, tax/compliance and cash settlement practices with the shop's accountant and applicable Telangana requirements.
