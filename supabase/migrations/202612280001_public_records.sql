-- Mirrors lib/catalog/sources.ts; scripts/test-db.sh fails when the two drift apart.
insert into source_reliability (source, base_reliability, freshness_half_life_days, default_weight, default_weight_cap, notes) values
  ('PEERS', 0.90, 90, 0.05, 0.10, 'SEC EDGAR (figures of companies in the same field)'),
  ('SECSEARCH', 0.80, 60, 0.05, 0.10, 'SEC EDGAR full text search'),
  ('LOBBYING', 0.85, 90, 0.05, 0.10, 'US lobbying reports (LDA.gov)'),
  ('TRIALS', 0.90, 90, 0.05, 0.10, 'ClinicalTrials.gov'),
  ('FDA', 0.90, 90, 0.05, 0.10, 'openFDA'),
  ('CPSC', 0.90, 90, 0.05, 0.10, 'US Consumer Product Safety Commission'),
  ('NHTSA', 0.90, 90, 0.05, 0.10, 'US National Highway Traffic Safety Administration'),
  ('GRANTS', 0.90, 60, 0.05, 0.10, 'Grants.gov'),
  ('CISA', 0.90, 60, 0.05, 0.10, 'US Cybersecurity and Infrastructure Security Agency');
