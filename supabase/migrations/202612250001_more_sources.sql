-- Mirrors lib/catalog/sources.ts; scripts/test-db.sh fails when the two drift apart.
update source_reliability set default_weight = 0.40, default_weight_cap = 0.50 where source = 'EDGAR';
insert into source_reliability (source, base_reliability, freshness_half_life_days, default_weight, default_weight_cap, notes) values
  ('USASPENDING', 0.90, 180, 0.08, 0.20, 'USAspending.gov'),
  ('SECTOR',      0.85, 60,  0.12, 0.25, 'US Census Bureau and US Bureau of Labor Statistics'),
  ('LCA',         0.70, 180, 0.10, 0.20, 'US Department of Labor visa disclosure data');
