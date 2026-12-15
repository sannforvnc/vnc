ALTER TABLE games ADD COLUMN needs_network boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT network_public_only CHECK (NOT needs_network OR owner IS NULL);
UPDATE games SET needs_network = true WHERE owner IS NULL AND lower(trim(name)) = 'ksatria online';
