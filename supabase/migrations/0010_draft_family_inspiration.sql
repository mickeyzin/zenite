-- Aprovação de rascunhos com família olfativa e perfume de referência (precisa da 0008). Pode rodar mais de uma vez.
create or replace function public.approve_draft(draft uuid)
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  d public.import_drafts;
  b public.brands;
  pid uuid;
  existed boolean;
  size_ml numeric;
  src text;
  yr int;
  slug_ text;
  ref text;
  ref_id uuid;
begin
  if not public.is_admin() then raise exception 'acesso negado'; end if;
  select * into d from public.import_drafts where id = draft for update;
  if not found then raise exception 'rascunho não encontrado'; end if;
  if d.perfume_id is not null then return d.perfume_id; end if;
  if coalesce(d.payload->>'name', '') = '' then raise exception 'rascunho sem nome'; end if;

  select * into b from public.brands where slug = d.brand_slug;
  if not found then
    insert into public.brands (slug, name)
    values (d.brand_slug, coalesce(nullif(d.payload->>'brandName', ''), initcap(replace(d.brand_slug, '-', ' '))))
    returning * into b;
  end if;

  src := coalesce(nullif(d.payload->>'sourceLabel', ''), 'Site oficial (' || b.name || ')');
  size_ml := nullif(replace(regexp_replace(coalesce(d.payload->>'size', ''), '[^0-9.,]', '', 'g'), ',', '.'), '')::numeric;
  yr := case when coalesce(d.payload->>'year', '') ~ '^\d{4}$' then (d.payload->>'year')::int end;
  slug_ := public.slugify(b.name || ' ' || (d.payload->>'name'));

  select id into pid from public.perfumes where slug = slug_;
  existed := found;

  if not existed then
    insert into public.perfumes (slug, brand_id, name, full_name, sku, volume_ml, gender, gender_status,
                                 year, year_status, year_note, perfumers, perfumers_status, perfumers_note,
                                 notes_status, notes_note, status)
    values (slug_, b.id, d.payload->>'name', b.name || ' ' || (d.payload->>'name'),
            d.payload->>'sku', size_ml, d.payload->>'gender',
            case when d.payload->>'gender' is not null and d.payload->>'sourceLabel' is null then 'verificado'::public.data_status else 'a-confirmar' end,
            yr, 'a-confirmar', case when yr is not null then 'Fonte: ' || src end,
            case when jsonb_typeof(d.payload->'perfumers') = 'array' then array(select jsonb_array_elements_text(d.payload->'perfumers')) end,
            'a-confirmar', case when jsonb_typeof(d.payload->'perfumers') = 'array' then 'Fonte: ' || src end,
            case
              when nullif(d.payload->>'notesStatus', '') is not null then (d.payload->>'notesStatus')::public.data_status
              when jsonb_typeof(d.payload->'notes') = 'object' then 'verificado'::public.data_status
              else 'a-confirmar'
            end,
            coalesce(nullif(d.payload->>'notesNote', ''), 'Pirâmide do site oficial da marca.'),
            'rascunho')
    returning id into pid;

    perform public.draft_poster(pid, d.payload);

    -- Família olfativa informada pela marca.
    if coalesce(d.payload->>'family', '') <> '' then
      update public.perfumes set family = left(d.payload->>'family', 120), family_status = 'verificado', family_note = 'Fonte: ' || src
       where id = pid;
    end if;

    -- Perfume de referência citado pela própria marca ("agradará quem aprecia X"). Liga ao catálogo
    -- quando o nome bate com um único perfume de outra marca; senão fica só o nome.
    ref := nullif(btrim(d.payload->>'inspiredName'), '');
    if ref is not null then
      select case when count(*) = 1 then min(p.id::text)::uuid end into ref_id
        from public.perfumes p where lower(p.name) = lower(ref) and p.brand_id <> b.id;
      update public.perfumes
         set inspired_by_id = ref_id,
             inspired_by_name = case when ref_id is null then left(ref, 120) end,
             inspired_note = left('Referência citada pela própria ' || b.name || ' ("agradará quem aprecia ' || ref || '"). A marca não tem vínculo com o original.', 300)
       where id = pid;
    end if;

    if jsonb_typeof(d.payload->'notes') = 'object' then
      perform public.set_perfume_notes(pid,
        array(select jsonb_array_elements_text(coalesce(d.payload->'notes'->'top', '[]'))),
        array(select jsonb_array_elements_text(coalesce(d.payload->'notes'->'heart', '[]'))),
        array(select jsonb_array_elements_text(coalesce(d.payload->'notes'->'base', '[]'))));
    end if;
  end if;

  insert into public.perfume_sources (perfume_id, field, label, url)
  select pid, 'notas', src, d.url
  where not exists (select 1 from public.perfume_sources where perfume_id = pid and url = d.url);

  update public.import_drafts
     set status = 'aprovado', perfume_id = pid, reviewed_by = auth.uid(), reviewed_at = now()
   where id = draft;
  return pid;
end;
$$;

revoke execute on function public.approve_draft(uuid) from public, anon;
grant execute on function public.approve_draft(uuid) to authenticated;

-- Rascunhos já aprovados: preenche família e referência que ainda estejam vazias.
update public.perfumes p
   set family = left(d.payload->>'family', 120), family_status = 'verificado', family_note = 'Fonte: Site oficial (' || br.name || ')'
  from public.import_drafts d join public.brands br on br.slug = d.brand_slug
 where d.perfume_id = p.id and d.status = 'aprovado' and coalesce(d.payload->>'family', '') <> '' and coalesce(p.family, '') = '';
