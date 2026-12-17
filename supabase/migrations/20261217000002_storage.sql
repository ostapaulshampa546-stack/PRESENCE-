-- =====================================================================
-- SMART PRESENCE — Stockage (photos, logos, justificatifs)
-- Chemins : {org_id}/photos/…, {org_id}/logo/…, {org_id}/requests/{user_id}/…
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', false, 5242880,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

create or replace function public.storage_org(p_name text)
returns uuid language sql immutable as $$
  select case when split_part(p_name, '/', 1) ~ '^[0-9a-f-]{36}$' then split_part(p_name, '/', 1)::uuid end;
$$;
grant execute on function public.storage_org(text) to authenticated;

create policy media_read on storage.objects for select to authenticated using (
  bucket_id = 'media' and (
    public.is_org_staff(public.storage_org(name))
    or (split_part(name, '/', 2) = 'requests' and split_part(name, '/', 3) = auth.uid()::text)
    or (split_part(name, '/', 2) in ('photos', 'logo') and public.has_org_role(public.storage_org(name)))
  )
);

create policy media_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'media' and (
    (split_part(name, '/', 2) in ('photos', 'logo') and public.is_org_manager(public.storage_org(name)))
    or (split_part(name, '/', 2) = 'requests' and split_part(name, '/', 3) = auth.uid()::text
        and public.has_org_role(public.storage_org(name)))
  )
);

create policy media_update on storage.objects for update to authenticated using (
  bucket_id = 'media' and split_part(name, '/', 2) in ('photos', 'logo') and public.is_org_manager(public.storage_org(name))
);

create policy media_delete on storage.objects for delete to authenticated using (
  bucket_id = 'media' and public.is_org_manager(public.storage_org(name))
);
