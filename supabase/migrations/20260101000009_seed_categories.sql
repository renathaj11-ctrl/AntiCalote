-- =============================================================================
-- 0009 — Categorias padrão (family_id NULL = globais, somente leitura)
-- =============================================================================

insert into public.categories (family_id, name, icon)
select v.family_id, v.name, v.icon
from (
  values
    (null::uuid, 'Supermercado', 'shopping-cart'),
    (null::uuid, 'Padaria', 'croissant'),
    (null::uuid, 'Açougue', 'beef'),
    (null::uuid, 'Bebidas', 'beer'),
    (null::uuid, 'Restaurante', 'utensils'),
    (null::uuid, 'Delivery', 'bike'),
    (null::uuid, 'Limpeza', 'spray-can'),
    (null::uuid, 'Casa', 'house'),
    (null::uuid, 'Transporte', 'car'),
    (null::uuid, 'Outros', 'circle-ellipsis')
) as v (family_id, name, icon)
where not exists (
  select 1 from public.categories c
  where c.family_id is null and lower(c.name) = lower(v.name)
);
