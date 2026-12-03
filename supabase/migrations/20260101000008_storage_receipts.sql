-- =============================================================================
-- 0008 — Storage privado de comprovantes
-- =============================================================================
-- Convenção de caminho: {family_id}/{expense_id}/{uuid}.{ext}
-- O bucket é privado; a leitura no app é feita por URL assinada de curta duração.
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'receipts',
  'receipts',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Leitura: qualquer membro ativo da família dona do caminho.
drop policy if exists "receipts: family members can read" on storage.objects;
create policy "receipts: family members can read"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'receipts'
  and public.is_family_member(public.safe_uuid((storage.foldername(name))[1]))
);

-- Upload: membro ativo da família, sempre dentro da pasta da própria família.
drop policy if exists "receipts: family members can upload" on storage.objects;
create policy "receipts: family members can upload"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'receipts'
  and public.is_family_member(public.safe_uuid((storage.foldername(name))[1]))
);

-- Remoção/alteração: apenas administradores da família (evita apagar prova).
drop policy if exists "receipts: admins can delete" on storage.objects;
create policy "receipts: admins can delete"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'receipts'
  and public.is_family_admin(public.safe_uuid((storage.foldername(name))[1]))
);

drop policy if exists "receipts: admins can update" on storage.objects;
create policy "receipts: admins can update"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'receipts'
  and public.is_family_admin(public.safe_uuid((storage.foldername(name))[1]))
)
with check (
  bucket_id = 'receipts'
  and public.is_family_admin(public.safe_uuid((storage.foldername(name))[1]))
);
