CREATE TABLE brand (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(160) NOT NULL UNIQUE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE product (
  id BIGSERIAL PRIMARY KEY,
  brand_id BIGINT NOT NULL REFERENCES brand(id),
  product_name VARCHAR(180) NOT NULL,
  category VARCHAR(40),
  bottle_size_ml INTEGER,
  bottles_per_case INTEGER NOT NULL CHECK (bottles_per_case > 0),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (brand_id, product_name, bottle_size_ml)
);

CREATE TABLE product_mrp_history (
  id BIGSERIAL PRIMARY KEY,
  product_id BIGINT NOT NULL REFERENCES product(id),
  mrp_per_bottle NUMERIC(12,2) NOT NULL CHECK (mrp_per_bottle >= 0),
  effective_from DATE NOT NULL,
  effective_to DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);
CREATE INDEX idx_mrp_product_dates ON product_mrp_history(product_id, effective_from, effective_to);

CREATE TABLE business_day (
  id BIGSERIAL PRIMARY KEY,
  business_date DATE NOT NULL UNIQUE,
  status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','CLOSED')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMPTZ
);

CREATE TABLE stock_receipt (
  id BIGSERIAL PRIMARY KEY,
  business_date DATE NOT NULL REFERENCES business_day(business_date),
  product_id BIGINT NOT NULL REFERENCES product(id),
  cases INTEGER NOT NULL DEFAULT 0 CHECK (cases >= 0),
  loose_bottles INTEGER NOT NULL DEFAULT 0 CHECK (loose_bottles >= 0),
  reference_note VARCHAR(240),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (cases > 0 OR loose_bottles > 0)
);

CREATE TABLE daily_closing_stock (
  id BIGSERIAL PRIMARY KEY,
  business_date DATE NOT NULL REFERENCES business_day(business_date),
  product_id BIGINT NOT NULL REFERENCES product(id),
  closing_bottles INTEGER NOT NULL CHECK (closing_bottles >= 0),
  mrp_snapshot NUMERIC(12,2) NOT NULL CHECK (mrp_snapshot >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_date, product_id)
);

CREATE TABLE daily_payment (
  id BIGSERIAL PRIMARY KEY,
  business_date DATE NOT NULL REFERENCES business_day(business_date),
  payment_mode VARCHAR(12) NOT NULL CHECK (payment_mode IN ('CASH','UPI','CARD')),
  amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  UNIQUE (business_date, payment_mode)
);

CREATE TABLE expense (
  id BIGSERIAL PRIMARY KEY,
  business_date DATE NOT NULL REFERENCES business_day(business_date),
  category VARCHAR(100) NOT NULL,
  description VARCHAR(240),
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  paid_from VARCHAR(12) NOT NULL CHECK (paid_from IN ('CASH','UPI','CARD')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE audit_log (
  id BIGSERIAL PRIMARY KEY,
  entity_type VARCHAR(60) NOT NULL,
  entity_id BIGINT,
  action VARCHAR(30) NOT NULL,
  details JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
