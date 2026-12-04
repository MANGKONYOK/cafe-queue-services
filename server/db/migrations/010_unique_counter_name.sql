-- 010 unique counter name (BR-11, I-19): two counters never share a name, ignoring case.

-- Up Migration
CREATE UNIQUE INDEX uq_service_categories_name ON service_categories (lower(name));

-- Down Migration
DROP INDEX uq_service_categories_name;
